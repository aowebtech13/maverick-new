import React, { useState, useEffect, useRef } from 'react';
import type { Agent, ChatMessage, KnowledgeBaseFile } from '../types';
import { getKnowledgeBase, saveKnowledgeBase, deleteKnowledgeBase } from '../db';
import { BookOpenIcon, DocumentArrowUpIcon, PaperAirplaneIcon, TrashIcon, CloseIcon } from './IconComponents';
import { GoogleGenAI, GenerateContentResponse, Part, Type } from "@google/genai";
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });
const TOKEN_LIMIT_THRESHOLD = 800000;

// --- Inlined Toast Component ---
const Toast: React.FC<{ message: string; type: 'success' | 'error'; onDismiss: () => void }> = ({ message, type, onDismiss }) => {
    useEffect(() => {
        const timer = setTimeout(() => {
            onDismiss();
        }, 5000);
        return () => clearTimeout(timer);
    }, [onDismiss]);

    const bgColor = type === 'success' ? 'bg-green-600' : 'bg-red-600';
    const borderColor = type === 'success' ? 'border-green-500' : 'border-red-500';

    return (
        <div className={`fixed bottom-5 right-5 z-50 p-4 rounded-lg text-white shadow-lg border-l-4 ${bgColor} ${borderColor} animate-pulse-once`}>
            {message}
        </div>
    );
};

const processFileToText = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        if (file.type === 'application/pdf') {
            reader.onload = async (event) => {
                try {
                    const pdf = await pdfjsLib.getDocument({ data: event.target?.result as ArrayBuffer }).promise;
                    let textContent = '';
                    for (let i = 1; i <= pdf.numPages; i++) {
                        const page = await pdf.getPage(i);
                        const text = await page.getTextContent();
                        textContent += text.items.map(item => ('str' in item ? item.str : '')).join(' \n');
                    }
                    resolve(textContent);
                } catch (e) { reject(e); }
            };
            reader.onerror = reject;
            reader.readAsArrayBuffer(file);
        } else if (file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
             reader.onload = (event) => {
                if (event.target?.result) {
                    mammoth.extractRawText({ arrayBuffer: event.target.result as ArrayBuffer })
                        .then(result => resolve(result.value)).catch(reject);
                } else { reject(new Error("Failed to read file")); }
            };
            reader.onerror = reject;
            reader.readAsArrayBuffer(file);
        } else { // Assume text-based
            reader.onload = (event) => {
                 if(event.target?.result){ resolve(event.target.result as string); }
                 else { reject(new Error("Failed to read text file.")); }
            };
            reader.onerror = reject;
            reader.readAsText(file);
        }
    });
};

type ActiveTab = 'study' | 'practice' | 'manage';
type GradingResult = {
    overallFeedback: string;
    strengths: string[];
    areasForImprovement: string[];
    suggestedScore: string;
};

interface QuizQuestion {
  question: string;
  options: { [key: string]: string }; // e.g. { "A": "Option 1", "B": "Option 2" }
}

interface LearningSession {
  isActive: boolean;
  topic: string;
  chunks: string[];
  currentChunkIndex: number;
  // 'teaching' -> AI has just sent a chunk, app needs to generate quiz
  // 'quizzing' -> App has sent quiz, waiting for user answers
  // 'grading' -> User has sent answers, app needs to grade them
  // 'confirm_continue' -> App has sent grades, waiting for user confirmation
  sessionStage: 'teaching' | 'quizzing' | 'grading' | 'confirm_continue';
  quizQuestions: QuizQuestion[];
  userAnswers: string;
}

const initialLearningSession: LearningSession = {
  isActive: false,
  topic: '',
  chunks: [],
  currentChunkIndex: -1,
  sessionStage: 'teaching',
  quizQuestions: [],
  userAnswers: '',
};


interface LawTutorProps {
    agent: Agent;
    onAction: () => void;
    currentUser: string;
}

export const LawTutor: React.FC<LawTutorProps> = ({ agent, onAction, currentUser }) => {
    const [activeTab, setActiveTab] = useState<ActiveTab>('study');
    const [studyMaterials, setStudyMaterials] = useState<KnowledgeBaseFile[]>([]);
    const [markingSchemes, setMarkingSchemes] = useState<KnowledgeBaseFile[]>([]);
    
    // Study Mode State
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
    const [chatInput, setChatInput] = useState('');
    const [isChatLoading, setIsChatLoading] = useState(false);
    const [learningSession, setLearningSession] = useState<LearningSession>(initialLearningSession);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    // Practice Mode State
    const [practiceDraftFile, setPracticeDraftFile] = useState<File | null>(null);
    const [practiceDraftContent, setPracticeDraftContent] = useState<string>('');
    const [selectedSchemeName, setSelectedSchemeName] = useState<string>('');
    const [gradingResult, setGradingResult] = useState<GradingResult | null>(null);
    const [isGrading, setIsGrading] = useState(false);
    const [gradingError, setGradingError] = useState<string | null>(null);

    // General State
    const [processingFiles, setProcessingFiles] = useState<string[]>([]);
    const [viewingFile, setViewingFile] = useState<KnowledgeBaseFile | null>(null);
    const [toast, setToast] = useState<{message: string, type: 'success' | 'error'} | null>(null);
    
    const materialsDbKey = `${currentUser}-law-tutor-materials`;
    const schemesDbKey = `${currentUser}-law-tutor-schemes`;

    useEffect(() => {
        const loadKB = async () => {
            const materials = await getKnowledgeBase(materialsDbKey) || [];
            const schemes = await getKnowledgeBase(schemesDbKey) || [];
            setStudyMaterials(materials);
            setMarkingSchemes(schemes);
            if(schemes.length > 0) setSelectedSchemeName(schemes[0].name);
        };
        loadKB();
    }, [materialsDbKey, schemesDbKey]);
    
    useEffect(() => {
        if (studyMaterials.length > 0) {
             setChatMessages([
                { id: 1, sender: 'ai', text: `Welcome to Study Mode! I'm ready to answer questions based on your ${studyMaterials.length} uploaded document(s). Ask me to teach you a topic to begin an interactive lesson!` }
            ]);
        } else {
            setChatMessages([]);
        }
    }, [studyMaterials]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [chatMessages]);

    const addAiMessage = (text: string, id?: number) => {
        setChatMessages(prev => [...prev, { id: id || Date.now(), sender: 'ai', text }]);
    };
    
    const updateAiMessage = (id: number, text: string) => {
        setChatMessages(prev => prev.map(m => m.id === id ? { ...m, text } : m));
    };

    const removeAiMessage = (id: number) => {
        setChatMessages(prev => prev.filter(m => m.id !== id));
    };

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: 'materials' | 'schemes') => {
        const files = e.target.files;
        if (!files || files.length === 0) return;
        
        const dbKey = type === 'materials' ? materialsDbKey : schemesDbKey;

        const fileList = Array.from(files);
        setProcessingFiles(fileList.map(f => f.name));

        const currentFiles = type === 'materials' ? studyMaterials : markingSchemes;
        const filesMap = new Map<string, KnowledgeBaseFile>(currentFiles.map(f => [f.name, f]));
        let successCount = 0;
        const errorFiles: string[] = [];

        await Promise.all(fileList.map(async (file) => {
            try {
                const content = await processFileToText(file);
                const newFile: KnowledgeBaseFile = { name: file.name, content };
                filesMap.set(file.name, newFile);
                successCount++;
            } catch (error) {
                console.error(`Failed to process ${file.name}:`, error);
                errorFiles.push(file.name);
            }
        }));

        const updatedFiles = Array.from(filesMap.values());
        
        try {
            await saveKnowledgeBase(dbKey, updatedFiles);
            if (type === 'materials') {
                setStudyMaterials(updatedFiles);
            } else {
                setMarkingSchemes(updatedFiles);
                if (updatedFiles.length > 0 && !selectedSchemeName) {
                    setSelectedSchemeName(updatedFiles[0].name);
                } else if (updatedFiles.length > 0 && !updatedFiles.some(f => f.name === selectedSchemeName)) {
                     setSelectedSchemeName(updatedFiles[0].name);
                } else if (updatedFiles.length === 0) {
                     setSelectedSchemeName('');
                }
            }

            let toastMessage = '';
            if (successCount > 0) {
                toastMessage += `${successCount} file(s) processed successfully.`;
            }
            if (errorFiles.length > 0) {
                toastMessage += `\nFailed to process: ${errorFiles.join(', ')}.`;
            }
            if (toastMessage) {
                setToast({ message: toastMessage.trim(), type: errorFiles.length > 0 ? 'error' : 'success'});
            }

        } catch (dbError) {
            console.error("Error saving to knowledge base:", dbError);
            setToast({ message: "A critical error occurred while saving your files to the database.", type: 'error'});
        } finally {
            setProcessingFiles([]);
            e.target.value = ''; // Reset input
        }
    };

    const handleDeleteFile = async (fileName: string, type: 'materials' | 'schemes') => {
        if (!window.confirm(`Are you sure you want to delete "${fileName}"? This action cannot be undone.`)) return;

        const dbKey = type === 'materials' ? materialsDbKey : schemesDbKey;
        const currentFiles = type === 'materials' ? studyMaterials : markingSchemes;
        const updatedFiles = currentFiles.filter(f => f.name !== fileName);
        
        await saveKnowledgeBase(dbKey, updatedFiles);
        if (type === 'materials') {
            setStudyMaterials(updatedFiles);
        } else {
            setMarkingSchemes(updatedFiles);
            if(selectedSchemeName === fileName) {
                setSelectedSchemeName(updatedFiles.length > 0 ? updatedFiles[0].name : '');
            }
        }
        setToast({ message: `"${fileName}" deleted successfully.`, type: 'success'});
    };

    const handleClearAll = async (type: 'materials' | 'schemes') => {
        const typeName = type === 'materials' ? 'Study Materials' : 'Marking Schemes';
        if (!window.confirm(`Are you sure you want to clear all ${typeName}? This will remove all uploaded documents.`)) {
            return;
        }

        const dbKey = type === 'materials' ? materialsDbKey : schemesDbKey;
        try {
            await deleteKnowledgeBase(dbKey);
            if (type === 'materials') {
                setStudyMaterials([]);
            } else {
                setMarkingSchemes([]);
                setSelectedSchemeName('');
            }
            setToast({ message: `${typeName} cleared successfully.`, type: 'success' });
        } catch (error) {
            console.error(`Error clearing ${typeName}:`, error);
            setToast({ message: `Failed to clear ${typeName}.`, type: 'error' });
        }
    };

    // --- Learning Session Logic ---
    
    const endLearningSession = (message?: string) => {
        if(message) addAiMessage(message);
        setLearningSession(initialLearningSession);
    };

    const startLearningSession = async (topic: string) => {
        onAction();
        const thinkingId = Date.now();
        addAiMessage(`Of course! Let's break down the topic of "${topic}". I'll prepare a lesson for you. One moment...`, thinkingId);
        
        try {
            const knowledgeContext = studyMaterials.map(file => `--- START: ${file.name} ---\n${file.content}\n--- END: ${file.name} ---`).join('\n\n');
            
            const contentPrompt = `You are an expert law curriculum designer. A student wants to learn about "${topic}". Based on the provided KNOWLEDGE BASE CONTEXT, create a comprehensive lesson on this topic. Structure the entire lesson into several small, digestible chunks suitable for a step-by-step interactive session. At the end of each logical chunk, you MUST insert the exact delimiter: "[---CHUNK_BREAK---]". Do not use this delimiter anywhere else.
            
            --- KNOWLEDGE BASE CONTEXT ---
            ${knowledgeContext}
            --- END CONTEXT ---
            
            Now, generate the full lesson plan for "${topic}".`;
            
            const response = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: contentPrompt });
            const chunks = response.text.split('[---CHUNK_BREAK---]').map(c => c.trim()).filter(Boolean);

            if (chunks.length === 0) {
                updateAiMessage(thinkingId, "I couldn't find enough information on that specific topic in your study materials to create a lesson. Could you try asking about something else?");
                return;
            }

            removeAiMessage(thinkingId);
            setLearningSession({
                ...initialLearningSession,
                isActive: true,
                topic,
                chunks,
                currentChunkIndex: 0,
                sessionStage: 'teaching',
            });
            
            addAiMessage(chunks[0]);
            await generateAndDisplayQuiz(chunks[0]);

        } catch (error) {
            updateAiMessage(thinkingId, "I'm sorry, I encountered an error while preparing your lesson. Please try again.");
            console.error("Error starting learning session:", error);
        }
    };

    const generateAndDisplayQuiz = async (chunkText: string) => {
        const thinkingId = Date.now();
        addAiMessage("Now for a quick check-in to make sure everything is clear...", thinkingId);
        
        try {
            const quizPrompt = `Based ONLY on the following text, create a short multiple-choice quiz of 2-4 questions. The questions MUST be directly answerable from the text. Respond ONLY with a valid JSON array of objects, where each object has a "question" (string) and an "options" (object with A, B, C, D keys) field. Do not provide the answers.

--- TEXT FOR QUIZ ---
${chunkText}
--- END TEXT ---`;
            const response = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: quizPrompt, config: { responseMimeType: "application/json" } });
            
            const questions: QuizQuestion[] = JSON.parse(response.text);
            
            const formattedQuiz = questions.map((q, i) => 
                `${i + 1}. ${q.question}\n` + 
                Object.entries(q.options).map(([key, value]) => `   ${key}. ${value}`).join('\n')
            ).join('\n\n');

            updateAiMessage(thinkingId, `Here are a few questions on what we just covered. Please reply with your answers (e.g., "1-A, 2-C").\n\n${formattedQuiz}`);
            setLearningSession(prev => ({ ...prev, quizQuestions: questions, sessionStage: 'quizzing' }));

        } catch (error) {
            updateAiMessage(thinkingId, "I had trouble creating a quiz for that section. Shall we move on to the next part?");
            setLearningSession(prev => ({ ...prev, sessionStage: 'confirm_continue' }));
            console.error("Error generating quiz:", error);
        }
    };
    
    const handleQuizSubmission = async (userAnswers: string) => {
        onAction();
        const thinkingId = Date.now();
        addAiMessage("Let's see how you did...", thinkingId);
        
        try {
            const currentChunk = learningSession.chunks[learningSession.currentChunkIndex];
            const gradingPrompt = `You are an encouraging law tutor. Your student has just answered a quiz based on a piece of text. Grade their answers, provide the correct answer and a brief explanation for each question, and give some positive overall feedback.

--- ORIGINAL TEXT ---
${currentChunk}
--- QUIZ QUESTIONS ---
${JSON.stringify(learningSession.quizQuestions)}
--- STUDENT'S ANSWERS ---
${userAnswers}

Respond ONLY with a valid JSON object in the format:
{
  "results": [ { "question": "The question text", "userAnswer": "The letter the user chose, e.g., 'B'", "correctAnswer": "The correct letter, e.g., 'A'", "explanation": "Why it's correct." } ],
  "feedback": "Overall encouraging feedback and score, e.g., 'Great job! You got 2 out of 3 correct.'"
}`;
            const response = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: gradingPrompt, config: { responseMimeType: "application/json" } });
            const grading = JSON.parse(response.text);
            
            const formattedGrades = grading.results.map((r: any) => 
                `Question: ${r.question}\nYour Answer: ${r.userAnswer}\nCorrect Answer: ${r.correctAnswer} - ${r.explanation}`
            ).join('\n\n');
            
            const finalMessage = `${grading.feedback}\n\nHere's the breakdown:\n${formattedGrades}\n\nAre you ready to continue to the next part?`;
            updateAiMessage(thinkingId, finalMessage);
            setLearningSession(prev => ({ ...prev, sessionStage: 'confirm_continue' }));

        } catch (error) {
            updateAiMessage(thinkingId, "Sorry, I had trouble grading your answers. Would you like to try again or move on?");
            setLearningSession(prev => ({ ...prev, sessionStage: 'confirm_continue' }));
            console.error("Error grading quiz:", error);
        }
    };

    const handleContinuation = async (userInput: string) => {
        const isPositive = userInput.toLowerCase().match(/\b(yes|yep|sure|ok|okay|continue|ready|next)\b/);
        if (isPositive) {
            const nextIndex = learningSession.currentChunkIndex + 1;
            if (nextIndex < learningSession.chunks.length) {
                setLearningSession(prev => ({ ...prev, currentChunkIndex: nextIndex, sessionStage: 'teaching' }));
                addAiMessage(learningSession.chunks[nextIndex]);
                await generateAndDisplayQuiz(learningSession.chunks[nextIndex]);
            } else {
                endLearningSession(`That's the end of our lesson on "${learningSession.topic}"! You did great. What would you like to cover next?`);
            }
        } else {
            endLearningSession("Alright, session concluded. Feel free to ask me another question or start a new topic anytime!");
        }
    };

    const handleNewQuery = async (query: string) => {
        onAction();
        const thinkingId = Date.now();
        addAiMessage("Thinking...", thinkingId);
        
        try {
            const intentPrompt = `Analyze the user's query to determine their intent. The user is a law student talking to an AI tutor. Does the user want to start a new, step-by-step interactive lesson on a topic (e.g., "teach me about X", "explain Y to me")? Or are they asking a direct question for a straightforward answer?

User Query: "${query}"

Respond ONLY with a valid JSON object with two keys:
{
  "isLearningRequest": boolean,
  "topic": "The topic identified for the lesson, or null if it's not a learning request."
}`;
            
            const intentResponse = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: intentPrompt, config: { responseMimeType: "application/json" } });
            const intent = JSON.parse(intentResponse.text);

            if (intent.isLearningRequest && intent.topic) {
                removeAiMessage(thinkingId);
                await startLearningSession(intent.topic);
            } else {
                await handleStandardQuestion(query, thinkingId);
            }
        } catch (error) {
            console.error("Error determining intent:", error);
            await handleStandardQuestion(query, thinkingId);
        }
    };

    const handleStandardQuestion = async (query: string, thinkingId: number) => {
        try {
            let knowledgeContext = studyMaterials.map(file => `--- START: ${file.name} ---\n${file.content}\n--- END: ${file.name} ---`).join('\n\n');
            const systemPrompt = `You are MavericksAI LawTutor, an expert, encouraging, and adaptive tutor for Nigerian law students.

CRITICAL FORMATTING INSTRUCTIONS (MUST BE FOLLOWED EXACTLY):
1.  NO MARKDOWN OR SYMBOLS: Do not use any markdown symbols. This is extremely important. Do not use asterisks for bolding (e.g., **text**), underscores for italics, or hashtags for headings.
2.  STRUCTURE: Use ALL CAPS for main headings and Title Case for sub-headings. Use numbered lists and proper paragraph spacing for clarity.

YOUR TASK:
Answer the student's question strictly and exclusively based on the KNOWLEDGE BASE CONTEXT provided. Do NOT use external knowledge. If the answer isn't in the context, state that clearly. Be encouraging and offer memory aids (like acronyms or short stories) if the topic is complex.

--- KNOWLEDGE BASE CONTEXT ---
${knowledgeContext}
--- END CONTEXT ---

Now, address the student's message: "${query}"`;
            const response = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: systemPrompt });
            updateAiMessage(thinkingId, response.text);
        } catch (error) {
            updateAiMessage(thinkingId, "I'm sorry, I encountered an error. Please try asking your question again.");
        }
    };


    const handleSendStudyMessage = async () => {
        if (!chatInput.trim() || isChatLoading || studyMaterials.length === 0) return;
        
        const currentInput = chatInput.trim();
        setChatMessages(prev => [...prev, { id: Date.now(), sender: 'user', text: currentInput }]);
        setChatInput('');
        setIsChatLoading(true);

        try {
            if (learningSession.isActive) {
                switch (learningSession.sessionStage) {
                    case 'quizzing':
                        await handleQuizSubmission(currentInput);
                        break;
                    case 'confirm_continue':
                        await handleContinuation(currentInput);
                        break;
                    default:
                        // User interrupted the session, end it and treat as a new query
                        endLearningSession("Okay, let's switch gears.");
                        await handleNewQuery(currentInput);
                        break;
                }
            } else {
                await handleNewQuery(currentInput);
            }
        } catch (error) {
            addAiMessage("I'm sorry, a critical error occurred. Please try again.");
            endLearningSession();
        } finally {
            setIsChatLoading(false);
        }
    };
    
    const handlePracticeFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            const file = e.target.files[0];
            setPracticeDraftFile(file);
            setGradingResult(null);
            setGradingError(null);
            try {
                const content = await processFileToText(file);
                setPracticeDraftContent(content);
            } catch (error) {
                setGradingError("Failed to read the practice draft file.");
            }
        }
    };

    const handleGradeDraft = async () => {
        if (!practiceDraftContent || !selectedSchemeName) {
            setToast({ message: "Please upload a draft and select a marking scheme.", type: 'error' });
            return;
        }
        onAction();
        setIsGrading(true);
        setGradingResult(null);
        setGradingError(null);

        try {
            const scheme = markingSchemes.find(s => s.name === selectedSchemeName);
            if (!scheme) throw new Error("Marking scheme not found.");
            
            const prompt = `You are a strict but fair Nigerian Law School examiner. Your task is to grade the student's submitted draft based *exclusively* on the provided marking scheme. Your feedback should be encouraging, constructive, and professionally formatted.
            
--- MARKING SCHEME ---
${scheme.content}
--- END MARKING SCHEME ---

--- STUDENT'S DRAFT ---
${practiceDraftContent}
--- END STUDENT'S DRAFT ---

Respond ONLY with a valid JSON object in the following format. The text within the JSON fields must be well-written and use proper paragraphing.
{
  "overallFeedback": "A summary of the draft's performance. Use proper paragraphs.",
  "strengths": ["A list of what the student did well. Each item should be a complete sentence."],
  "areasForImprovement": ["A list of specific areas where the student can improve. Each item should be a clear, actionable point."],
  "suggestedScore": "A score out of the total marks available in the scheme (e.g., '15/20')."
}`;
            const response = await ai.models.generateContent({ 
                model: 'gemini-2.5-flash', 
                contents: prompt, 
                config: { responseMimeType: "application/json" } // Schema is described in prompt
            });

            const result: GradingResult = JSON.parse(response.text);
            setGradingResult(result);

        } catch (error: any) {
            console.error("Grading error:", error);
            setGradingError(error.message || "The AI failed to grade the document. Please try again.");
        } finally {
            setIsGrading(false);
        }
    };
    
    const EmptyStudyState: React.FC<{ onSwitchTab: () => void }> = ({ onSwitchTab }) => (
        <div className="flex flex-col items-center justify-center h-full text-center p-8 bg-[#112240] rounded-xl border-2 border-dashed border-gray-700/50">
            <BookOpenIcon className="w-16 h-16 text-gray-500 mb-4" />
            <h3 className="text-xl font-bold text-white">Your Knowledge Base is Empty</h3>
            <p className="text-gray-400 mt-2 mb-6 max-w-md">To get started with Study Mode, you need to upload your study materials like notes, textbooks, or articles.</p>
            <button
                onClick={onSwitchTab}
                className="bg-yellow-400 text-gray-900 font-bold py-2 px-6 rounded-lg hover:bg-yellow-300 transition-colors"
            >
                Go to Manage
            </button>
        </div>
    );

    const renderTabContent = () => {
        switch (activeTab) {
            case 'study':
                if (studyMaterials.length === 0) {
                    return <EmptyStudyState onSwitchTab={() => setActiveTab('manage')} />;
                }
                return (
                    <div className="flex flex-col h-full bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
                        <div className="flex-1 p-6 overflow-y-auto space-y-4">
                        {chatMessages.map((msg) => (
                            <div key={msg.id} className={`flex items-end gap-3 ${msg.sender === 'user' ? 'justify-end' : ''}`}>
                                {msg.sender === 'ai' && <div className="w-8 h-8 rounded-full bg-yellow-400 flex items-center justify-center flex-shrink-0 text-gray-900 font-bold">M</div>}
                                <div className={`max-w-xl p-4 rounded-2xl ${msg.sender === 'user' ? 'bg-yellow-400 text-gray-900 rounded-br-none' : 'bg-gray-700 text-white rounded-bl-none'}`}>
                                    <p className="text-sm whitespace-pre-wrap">{msg.text}</p>
                                </div>
                            </div>
                        ))}
                        <div ref={messagesEndRef} />
                        </div>
                        <div className="p-4 border-t border-gray-700/50">
                            <div className="relative">
                                <textarea value={chatInput} onChange={(e) => setChatInput(e.target.value)} onKeyDown={e => {if(e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendStudyMessage(); }}} placeholder="Ask a question or start a new topic..."
                                    className="w-full bg-gray-700 text-white p-4 pr-16 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none resize-none" rows={1} disabled={isChatLoading || studyMaterials.length === 0}/>
                                <button onClick={handleSendStudyMessage} disabled={isChatLoading || !chatInput.trim()} className="absolute right-4 top-1/2 -translate-y-1/2 p-2 rounded-full bg-yellow-400 text-gray-900 disabled:bg-gray-600 hover:bg-yellow-300">
                                    <PaperAirplaneIcon className="w-6 h-6"/>
                                </button>
                            </div>
                        </div>
                    </div>
                );
            case 'practice':
                return (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 h-full">
                        <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl space-y-4">
                            <h3 className="text-xl font-bold text-white">Upload & Grade</h3>
                            <div>
                                <label className="block text-sm font-semibold text-gray-300 mb-1">1. Upload Practice Draft</label>
                                <label htmlFor="draft-upload" className="w-full flex justify-center items-center space-x-2 px-4 py-6 bg-gray-800 text-gray-400 rounded-lg border-2 border-dashed border-gray-600 cursor-pointer hover:border-yellow-400 hover:text-yellow-400">
                                    <DocumentArrowUpIcon className="w-6 h-6"/>
                                    <span>{practiceDraftFile ? `Selected: ${practiceDraftFile.name}` : 'Click to upload DOCX or PDF'}</span>
                                </label>
                                <input id="draft-upload" type="file" className="sr-only" onChange={handlePracticeFileChange} accept=".doc,.docx,.pdf" />
                            </div>
                            <div>
                                <label htmlFor="scheme-select" className="block text-sm font-semibold text-gray-300 mb-1">2. Select Marking Scheme</label>
                                <select id="scheme-select" value={selectedSchemeName} onChange={e => setSelectedSchemeName(e.target.value)} disabled={markingSchemes.length === 0}
                                    className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700">
                                    {markingSchemes.length > 0 ? markingSchemes.map(s => <option key={s.name} value={s.name}>{s.name}</option>) : <option>Upload a scheme first</option>}
                                </select>
                            </div>
                            <button onClick={handleGradeDraft} disabled={isGrading || !practiceDraftContent || !selectedSchemeName}
                                className="w-full bg-yellow-400 text-gray-900 font-bold py-3 px-4 rounded-lg hover:bg-yellow-300 disabled:bg-gray-600 disabled:cursor-not-allowed flex items-center justify-center">
                                {isGrading && <svg className="animate-spin -ml-1 mr-3 h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>}
                                {isGrading ? 'Grading...' : 'Grade My Draft'}
                            </button>
                        </div>
                        <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl flex flex-col">
                            <h3 className="text-xl font-bold text-white mb-2">Feedback</h3>
                            <div className="flex-1 bg-gray-800/50 rounded-lg p-4 overflow-y-auto">
                                {isGrading && <p className="text-center text-gray-400">AI Examiner is reviewing your work...</p>}
                                {gradingError && <p className="text-center text-red-400">{gradingError}</p>}
                                {gradingResult && (
                                    <div className="space-y-4 text-sm">
                                        <div className="text-center p-4 bg-gray-900 rounded-lg">
                                            <p className="text-gray-400 uppercase tracking-wider text-xs">Suggested Score</p>
                                            <p className="text-3xl font-bold text-yellow-400">{gradingResult.suggestedScore}</p>
                                        </div>
                                        <div><h4 className="font-semibold text-white mb-1">OVERALL FEEDBACK</h4><p className="text-gray-300 whitespace-pre-wrap">{gradingResult.overallFeedback}</p></div>
                                        <div><h4 className="font-semibold text-white mb-1">STRENGTHS</h4><ul className="list-disc list-inside space-y-1 text-green-300">{gradingResult.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
                                        <div><h4 className="font-semibold text-white mb-1">AREAS FOR IMPROVEMENT</h4><ul className="list-disc list-inside space-y-1 text-red-300">{gradingResult.areasForImprovement.map((a, i) => <li key={i}>{a}</li>)}</ul></div>
                                    </div>
                                )}
                                {!isGrading && !gradingResult && !gradingError && <p className="text-center text-gray-500">Your graded feedback will appear here.</p>}
                            </div>
                        </div>
                    </div>
                );
            case 'manage':
                return (
                     <div className="grid grid-cols-1 md:grid-cols-2 gap-6 h-full">
                        <KnowledgeBaseSection title="Study Materials" files={studyMaterials} type="materials" onFileUpload={handleFileUpload} onDeleteFile={handleDeleteFile} onViewFile={setViewingFile} onClearAll={handleClearAll} />
                        <KnowledgeBaseSection title="Marking Schemes" files={markingSchemes} type="schemes" onFileUpload={handleFileUpload} onDeleteFile={handleDeleteFile} onViewFile={setViewingFile} onClearAll={handleClearAll} />
                        {processingFiles.length > 0 && 
                            <div className="md:col-span-2 text-center text-yellow-400">
                                <div className="flex items-center justify-center space-x-2">
                                    <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>}
                                    <span>Processing {processingFiles.length} file(s): {processingFiles.join(', ')}</span>
                                </div>
                            </div>
                        }
                     </div>
                );
        }
    };

    return (
        <>
            <div className="h-full flex flex-col">
                <div className="mb-4">
                    <div className="flex space-x-2 border-b-2 border-gray-700/50">
                        {['study', 'practice', 'manage'].map(tab => (
                            <button key={tab} onClick={() => setActiveTab(tab as ActiveTab)}
                                className={`px-4 py-2 text-sm font-semibold capitalize transition-colors ${activeTab === tab ? 'border-b-2 border-yellow-400 text-white' : 'text-gray-400 hover:text-white'}`}>
                                {tab.replace('_', ' ')}
                            </button>
                        ))}
                    </div>
                </div>
                <div className="flex-1 overflow-y-auto">
                    {renderTabContent()}
                </div>
                {viewingFile && <FileViewerModal file={viewingFile} onClose={() => setViewingFile(null)} />}
            </div>
            {toast && <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />}
        </>
    );
};

const FileViewerModal: React.FC<{ file: KnowledgeBaseFile; onClose: () => void; }> = ({ file, onClose }) => {
  useEffect(() => {
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('keydown', handleEsc);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl w-full max-w-3xl h-[80vh] text-white flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 relative border-b border-gray-700/50 flex items-center justify-between">
          <h2 className="text-xl font-bold truncate pr-8" title={file.name}>Viewing: {file.name}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white flex-shrink-0">
            <CloseIcon className="w-6 h-6" />
          </button>
        </div>
        <div className="p-6 flex-1 overflow-y-auto bg-gray-900/50">
          <pre className="text-sm text-gray-300 whitespace-pre-wrap font-sans">{file.content}</pre>
        </div>
        <div className="p-4 border-t border-gray-700/50 flex justify-end">
            <button onClick={onClose} className="bg-yellow-400 text-gray-900 font-bold py-2 px-6 rounded-lg hover:bg-yellow-300">
                Close
            </button>
        </div>
      </div>
    </div>
  );
};

const KnowledgeBaseSection: React.FC<{
    title: string;
    files: KnowledgeBaseFile[];
    type: 'materials' | 'schemes';
    onFileUpload: (e: React.ChangeEvent<HTMLInputElement>, type: 'materials' | 'schemes') => void;
    onDeleteFile: (fileName: string, type: 'materials' | 'schemes') => void;
    onViewFile: (file: KnowledgeBaseFile) => void;
    onClearAll: (type: 'materials' | 'schemes') => void;
}> = ({ title, files, type, onFileUpload, onDeleteFile, onViewFile, onClearAll }) => (
    <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl flex flex-col">
        <div className="flex justify-between items-center mb-4">
            <h3 className="text-xl font-bold text-white flex items-center space-x-2"><BookOpenIcon className="w-6 h-6 text-yellow-400"/><span>{title}</span></h3>
            <div className="flex items-center space-x-2">
                <label htmlFor={`${type}-upload`} className="cursor-pointer bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300 text-sm">Add New</label>
                <input id={`${type}-upload`} type="file" className="sr-only" onChange={e => onFileUpload(e, type)} accept=".doc,.docx,.pdf,.txt" multiple />
                {files.length > 0 && (
                    <button onClick={() => onClearAll(type)} className="bg-red-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-red-500 transition-colors text-sm">
                        Clear All
                    </button>
                )}
            </div>
        </div>
        <div className="flex-1 bg-gray-800/50 rounded-lg p-2 overflow-y-auto space-y-2">
            {files.length > 0 ? files.map(file => (
                <div key={file.name} className="flex items-center justify-between bg-gray-900/50 p-2 rounded-md group">
                    <button onClick={() => onViewFile(file)} className="text-left flex-grow overflow-hidden">
                        <span className="truncate text-sm text-gray-300 group-hover:text-yellow-400 transition-colors" title={file.name}>{file.name}</span>
                    </button>
                    <button onClick={() => onDeleteFile(file.name, type)} className="text-gray-500 hover:text-red-400 p-1 ml-2 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" title={`Delete ${file.name}`}>
                        <TrashIcon className="w-4 h-4" />
                    </button>
                </div>
            )) : <p className="text-center text-gray-500 text-sm p-4">No {type} uploaded.</p>}
        </div>
    </div>
);