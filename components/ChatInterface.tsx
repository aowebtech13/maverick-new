import React, { useState, useRef, useEffect } from 'react';
import type { ChatMessage, Agent, GroundingChunk } from '../types';
import { GoogleGenAI, GenerateContentResponse, Part, Type } from "@google/genai";
import { PaperAirplaneIcon, DocumentArrowUpIcon, XCircleIcon } from './IconComponents';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';

interface FileContent {
    type: 'text' | 'image';
    data: string; // text content or base64 data
    mimeType?: string; // for images
}

const processFile = (file: File): Promise<FileContent> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        if (file.type.startsWith('image/')) {
            reader.onload = (event) => {
                if(event.target?.result){
                    resolve({
                        type: 'image',
                        data: (event.target.result as string).split(',')[1],
                        mimeType: file.type,
                    });
                } else {
                    reject(new Error("Failed to read image file."));
                }
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        } else if (file.type === 'application/pdf') {
            reader.onload = async (event) => {
                try {
                    const pdf = await pdfjsLib.getDocument({ data: event.target?.result as ArrayBuffer }).promise;
                    let textContent = '';
                    for (let i = 1; i <= pdf.numPages; i++) {
                        const page = await pdf.getPage(i);
                        const text = await page.getTextContent();
                        textContent += text.items.map(item => ('str' in item ? item.str : '')).join(' ');
                    }
                    resolve({ type: 'text', data: textContent });
                } catch (e) {
                    reject(e);
                }
            };
            reader.onerror = reject;
            reader.readAsArrayBuffer(file);
        } else if (file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
             reader.onload = (event) => {
                if (event.target?.result) {
                    mammoth.extractRawText({ arrayBuffer: event.target.result as ArrayBuffer })
                        .then(result => resolve({ type: 'text', data: result.value }))
                        .catch(reject);
                } else {
                    reject(new Error("Failed to read file"));
                }
            };
            reader.onerror = reject;
            reader.readAsArrayBuffer(file);
        } else { // Assume text-based for others like .txt
            reader.onload = (event) => {
                 if(event.target?.result){
                    resolve({ type: 'text', data: event.target.result as string });
                 } else {
                    reject(new Error("Failed to read text file."));
                 }
            };
            reader.onerror = reject;
            reader.readAsText(file);
        }
    });
};

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });
const TOKEN_LIMIT_THRESHOLD = 800000; // Approx 800k chars, leaving buffer for prompt and response

interface ChatInterfaceProps {
  agent: Agent;
  onAction: () => void;
}

export const ChatInterface: React.FC<ChatInterfaceProps> = ({ agent, onAction }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedFileContent, setUploadedFileContent] = useState<FileContent | null>(null);
  
  // State for Advisor agent's jurisdiction flow
  const [isJurisdictionNeeded, setIsJurisdictionNeeded] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<{ text: string, fileContent: FileContent | null } | null>(null);
  const [confirmedJurisdiction, setConfirmedJurisdiction] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages([
        { id: 1, sender: 'ai', text: `Hello! I'm ${agent.name}. How can I assist you today?` }
    ]);
    // Reset Advisor-specific state when agent changes
    setIsJurisdictionNeeded(false);
    setPendingQuestion(null);
    setConfirmedJurisdiction(null);
  }, [agent.name]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            const file = e.target.files[0];
            setUploadedFile(file);
            try {
                const content = await processFile(file);
                setUploadedFileContent(content);
            } catch (error) {
                console.error("Error processing file:", error);
                alert("Sorry, I had trouble reading the uploaded file.");
                removeFile();
            }
        }
    };
    
    const removeFile = () => {
        setUploadedFile(null);
        setUploadedFileContent(null);
    }

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && !uploadedFile) || isLoading) return;

    onAction(); // Decrement usage count

    const userMessageText = input + (uploadedFile ? `\n\n[File Attached: ${uploadedFile.name}]` : '');
    const userMessage: ChatMessage = { id: Date.now(), sender: 'user', text: userMessageText };
    setMessages(prev => [...prev, userMessage]);
    
    const currentInput = input;
    let currentFileContent = uploadedFileContent;
    setInput('');
    removeFile(); 
    
    setIsLoading(true);

    const PLAIN_TEXT_INSTRUCTION = "IMPORTANT: Your response must be plain text only. Do not use emojis. Do not use any markdown formatting. This includes not using asterisks for bolding (e.g., **text**), underscores for italics, or hashtags for headings. The entire output must be clean text with standard paragraph breaks.";

    try {
        let finalPrompt = `You are ${agent.name}. ${PLAIN_TEXT_INSTRUCTION} Please answer the user's question. User question: ${currentInput}`;
        let shouldSkipApiCall = false;

        // --- New special multi-turn logic for Advisor ---
        if (agent.id === 'advisor') {
            // 1. Check if the question is within the Advisor's scope.
            const intentCheckPrompt = `Analyze the user's query. Is it a legal question, a law-related question, or a question about procedures for securing official approvals, registrations, licenses, authorizations, or permits? Respond ONLY with a JSON object with one key: "isLegalOrProcedural" (boolean). User Query: "${currentInput}"`;
            const intentResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: intentCheckPrompt,
                config: {
                    responseMimeType: "application/json",
                    responseSchema: { type: Type.OBJECT, properties: { isLegalOrProcedural: { type: Type.BOOLEAN } } }
                }
            });
            const intentResult = JSON.parse(intentResponse.text);

            if (!intentResult.isLegalOrProcedural) {
                const refusalMessage: ChatMessage = { 
                    id: Date.now() + 1, 
                    sender: 'ai', 
                    text: "I am the Advisor agent, and my capabilities are focused on answering legal questions, law-related inquiries, and questions about official procedures (like registrations and licenses). I am unable to assist with topics outside of this scope. How can I help you with a legal matter?"
                };
                setMessages(prev => [...prev, refusalMessage]);
                setIsLoading(false);
                return;
            }

            // 2. If it's a legal question, proceed with the jurisdiction check.
            const jurisdictionCheckPrompt = `Analyze the user's query. Is it a legal question that requires a specific jurisdiction (like a country or state) to be answered accurately? And, has the user already specified a jurisdiction *in this current query*? User Query: "${currentInput}". Respond ONLY with a JSON object with two keys: "isLegalQuestion" (boolean) and "isJurisdictionSpecified" (boolean).`;
            
            const checkResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash', contents: jurisdictionCheckPrompt,
                config: {
                    responseMimeType: "application/json",
                    responseSchema: { type: Type.OBJECT, properties: { isLegalQuestion: { type: Type.BOOLEAN }, isJurisdictionSpecified: { type: Type.BOOLEAN } } }
                }
            });
            const checkResult = JSON.parse(checkResponse.text);

            // Case A: User specified a jurisdiction in THIS message, overriding any previous one.
            if (checkResult.isJurisdictionSpecified) {
                const jurisdictionExtractPrompt = `From the user's query, extract the specific jurisdiction (e.g., country, state) mentioned. Respond with ONLY the name of the jurisdiction as a plain string. User Query: "${currentInput}"`;
                const extractResponse = await ai.models.generateContent({
                    model: 'gemini-2.5-flash',
                    contents: jurisdictionExtractPrompt
                });
                const newJurisdiction = extractResponse.text.trim();
                
                // Update session memory with the new jurisdiction
                setConfirmedJurisdiction(newJurisdiction);
                
                // Clear any pending "waiting for jurisdiction" state
                setIsJurisdictionNeeded(false);
                setPendingQuestion(null);
                
                finalPrompt = `You are ${agent.name}. ${PLAIN_TEXT_INSTRUCTION} The user has specified the jurisdiction is "${newJurisdiction}". Please answer their question: "${currentInput}"`;
            
            // Case B: It's a legal question, but no jurisdiction in THIS message.
            } else if (checkResult.isLegalQuestion) {
                // Do we have a jurisdiction from a previous turn?
                if (confirmedJurisdiction) {
                    // Yes, use the one from memory.
                    finalPrompt = `You are ${agent.name}. ${PLAIN_TEXT_INSTRUCTION} The user has confirmed the jurisdiction is "${confirmedJurisdiction}". Please answer their new question: "${currentInput}"`;
                } else {
                    // No, we need to ask for it.
                    setIsJurisdictionNeeded(true);
                    setPendingQuestion({ text: currentInput, fileContent: currentFileContent });
                    
                    const clarificationMessage: ChatMessage = { id: Date.now() + 1, sender: 'ai', text: 'To give you the most accurate information, could you please specify the jurisdiction (e.g., Nigeria, UK, California)?' };
                    setMessages(prev => [...prev, clarificationMessage]);
                    shouldSkipApiCall = true;
                }
            
            // Case C: It's not a legal question OR it's the answer to our clarification question.
            } else {
                // Check if we were waiting for a jurisdiction.
                if (isJurisdictionNeeded) {
                    const jurisdiction = currentInput;
                    setConfirmedJurisdiction(jurisdiction); // Remember for the session
                    setIsJurisdictionNeeded(false);
                    
                    const originalQuestion = pendingQuestion?.text;
                    currentFileContent = pendingQuestion?.fileContent; // Use the file from the original question
                    setPendingQuestion(null);

                    finalPrompt = `You are ${agent.name}. ${PLAIN_TEXT_INSTRUCTION} The user has specified the jurisdiction is "${jurisdiction}". Now, please answer their original question: "${originalQuestion}"`;
                }
                // If it wasn't a legal question and we weren't waiting, the default `finalPrompt` is sufficient.
            }
        }

        if (shouldSkipApiCall) {
            setIsLoading(false);
            return;
        }

      // --- Default single-turn logic (used by all agents and Advisor's final step) ---
      const parts: Part[] = [];
      let processedFileData = currentFileContent;

      if (processedFileData && processedFileData.type === 'text' && processedFileData.data.length > TOKEN_LIMIT_THRESHOLD) {
          const thinkingMessage: ChatMessage = { id: Date.now() + 0.1, sender: 'ai', text: 'Processing large document for context...' };
          setMessages(prev => [...prev, thinkingMessage]);
          try {
              const compressionPrompt = `You are a helpful summarization assistant. A user has uploaded a large document to provide context for their question. Your task is to read the document and create a concise summary of the key information relevant to the user's question. User's question: "${currentInput}"\n\n--- DOCUMENT CONTENT ---\n${processedFileData.data}`;
              const compressionResponse = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: compressionPrompt });
              processedFileData = { ...processedFileData, data: compressionResponse.text };
          } finally {
              setMessages(prev => prev.filter(m => m.id !== thinkingMessage.id));
          }
      }

      parts.push({text: finalPrompt});

      if(processedFileData) {
          if(processedFileData.type === 'text') {
              parts.push({ text: `\n\nHere is the content of an uploaded document for context:\n---DOCUMENT CONTENT---\n${processedFileData.data}`});
          } else if (processedFileData.type === 'image' && processedFileData.mimeType) {
              parts.push({ inlineData: { mimeType: processedFileData.mimeType, data: processedFileData.data } });
          }
      }

      const modelConfig: { tools?: any[] } = {};
      if (agent.id === 'advisor') {
        modelConfig.tools = [{ googleSearch: {} }];
      }

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: { parts: parts },
        config: modelConfig,
      });
      
      let sources = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      
      // For Advisor, only show sources if explicitly requested.
      if (agent.id === 'advisor') {
          const requestedSources = /sources?|citations?|references?|links?/i.test(currentInput);
          if (!requestedSources) {
              sources = []; // Clear sources if not requested
          }
      }
      
      const aiResponse: ChatMessage = { id: Date.now() + 1, sender: 'ai', text: response.text, sources };
      setMessages(prev => [...prev, aiResponse]);

    } catch (error) {
      console.error("Error during message handling:", error);
      // Reset state on error to avoid getting stuck
      setIsJurisdictionNeeded(false);
      setPendingQuestion(null);
      const errorMessage = error instanceof Error ? error.message : 'Sorry, I encountered an error. The request could not be processed. Please try again.';
      const errorResponse: ChatMessage = { id: Date.now() + 1, sender: 'ai', text: errorMessage };
      setMessages(prev => [...prev, errorResponse]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
      <div className="flex-1 p-6 overflow-y-auto space-y-4">
        {messages.map((msg) => (
          <div key={msg.id} className={`flex items-end gap-3 ${msg.sender === 'user' ? 'justify-end' : ''}`}>
            {msg.sender === 'ai' && (
              <div className="w-8 h-8 rounded-full bg-yellow-400 flex items-center justify-center flex-shrink-0 text-gray-900 font-bold">M</div>
            )}
            <div className={`max-w-xl p-4 rounded-2xl ${msg.sender === 'user' ? 'bg-yellow-400 text-gray-900 rounded-br-none' : 'bg-gray-700 text-white rounded-bl-none'}`}>
              <p className="text-sm whitespace-pre-wrap">{msg.text}</p>
              {msg.sources && msg.sources.length > 0 && (
                <div className="mt-3 border-t border-gray-600 pt-3">
                  <h4 className="text-xs font-bold text-gray-300 mb-2">Sources:</h4>
                  <ul className="space-y-1.5">
                    {msg.sources.map((source, index) => (
                        source.web?.uri && (
                            <li key={index} className="flex items-start">
                                <span className="text-yellow-400 mr-2 mt-0.5">&#8227;</span>
                                <a href={source.web.uri} target="_blank" rel="noopener noreferrer" 
                                   className="text-xs text-blue-400 hover:underline truncate" 
                                   title={source.web.title || source.web.uri}>
                                    {source.web.title || source.web.uri}
                                </a>
                            </li>
                        )
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        ))}
        {isLoading && ( <div className="flex items-end gap-3"> <div className="w-8 h-8 rounded-full bg-yellow-400 flex items-center justify-center flex-shrink-0 text-gray-900 font-bold">M</div> <div className="max-w-xl p-4 rounded-2xl bg-gray-700 text-white rounded-bl-none"> <div className="flex items-center space-x-2"> <div className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse"></div> <div className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse delay-150"></div> <div className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse delay-300"></div> </div> </div> </div> )}
        <div ref={messagesEndRef} />
      </div>
      
      {uploadedFile && (
          <div className="px-4 pb-2">
              <div className="bg-gray-700 p-2 rounded-lg flex items-center justify-between">
                  <span className="text-sm text-white truncate">Attached: {uploadedFile.name}</span>
                   <button onClick={removeFile} className="text-gray-400 hover:text-white">
                        <XCircleIcon className="w-5 h-5" />
                   </button>
              </div>
          </div>
      )}

      <div className="p-4 border-t border-gray-700/50">
        <form onSubmit={handleSendMessage} className="relative">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={isJurisdictionNeeded ? 'Please specify the jurisdiction...' : 'Ask a question or upload a document...'}
            className="w-full bg-gray-700 text-white p-4 pr-24 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none resize-none"
            rows={2}
            disabled={isLoading}
          />
          <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center space-x-2">
            <label htmlFor="chat-file-upload" className="p-2 rounded-full text-gray-400 hover:bg-gray-600 hover:text-white transition-colors cursor-pointer" title="Upload Document">
                <DocumentArrowUpIcon className="w-6 h-6"/>
                <input id="chat-file-upload" type="file" className="sr-only" onChange={handleFileChange} accept=".doc,.docx,.txt,.pdf,image/*" />
            </label>
            <button type="submit" disabled={isLoading || (!input.trim() && !uploadedFile)} className="p-2 rounded-full bg-yellow-400 text-gray-900 disabled:bg-gray-600 disabled:cursor-not-allowed hover:bg-yellow-300 transition-colors">
                <PaperAirplaneIcon className="w-6 h-6"/>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
