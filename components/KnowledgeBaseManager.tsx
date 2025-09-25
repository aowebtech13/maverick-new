import React, { useState, useEffect } from 'react';
import type { KnowledgeBaseFile } from '../types';
import { BookOpenIcon, TrashIcon } from './IconComponents';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import { getKnowledgeBase, saveKnowledgeBase, deleteKnowledgeBase } from '../db';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs`;

const KNOWLEDGE_BASE_KEY = 'law-tutor';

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
                        .then(result => resolve(result.value))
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
                    resolve(event.target.result as string);
                 } else {
                    reject(new Error("Failed to read text file."));
                 }
            };
            reader.onerror = reject;
            reader.readAsText(file);
        }
    });
};


export const KnowledgeBaseManager: React.FC = () => {
    const [knowledgeBaseFiles, setKnowledgeBaseFiles] = useState<KnowledgeBaseFile[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [processingFileNames, setProcessingFileNames] = useState<string[]>([]);

    useEffect(() => {
        const loadKB = async () => {
            try {
                const storedKb = await getKnowledgeBase(KNOWLEDGE_BASE_KEY);
                if (storedKb) {
                    setKnowledgeBaseFiles(storedKb);
                }
            } catch (error) {
                console.error("Could not read knowledge base from IndexedDB", error);
            }
        };
        loadKB();
    }, []);

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (!files || files.length === 0) return;

        setIsLoading(true);
        setProcessingFileNames(Array.from(files).map(f => f.name));

        try {
            const existingFiles = await getKnowledgeBase(KNOWLEDGE_BASE_KEY) || [];
            
            const newFiles = await Promise.all(
                Array.from(files).map(async (file) => ({
                    name: file.name,
                    content: await processFileToText(file)
                }))
            );

            const combinedFilesMap = new Map<string, KnowledgeBaseFile>();
            existingFiles.forEach(file => combinedFilesMap.set(file.name, file));
            newFiles.forEach(file => combinedFilesMap.set(file.name, file));
            
            const updatedKbFiles = Array.from(combinedFilesMap.values());
            
            await saveKnowledgeBase(KNOWLEDGE_BASE_KEY, updatedKbFiles);
            setKnowledgeBaseFiles(updatedKbFiles);
            alert(`${newFiles.length} file(s) processed. Knowledge base now contains ${updatedKbFiles.length} document(s).`);

        } catch (error) {
            console.error("Error updating knowledge base:", error);
            alert("Failed to process one or more files. Please check the file formats and try again.");
        } finally {
            setIsLoading(false);
            setProcessingFileNames([]);
            e.target.value = ''; // Reset file input
        }
    };

    const deleteFile = async (fileName: string) => {
        if (!window.confirm(`Are you sure you want to delete "${fileName}" from the knowledge base?`)) return;

        try {
            const updatedFiles = knowledgeBaseFiles.filter(f => f.name !== fileName);
            await saveKnowledgeBase(KNOWLEDGE_BASE_KEY, updatedFiles);
            setKnowledgeBaseFiles(updatedFiles);
            alert(`"${fileName}" has been removed from the knowledge base.`);
        } catch (error) {
            console.error("Error deleting file:", error);
            alert(`Failed to delete "${fileName}".`);
        }
    };

    const clearKnowledgeBase = async () => {
        if (window.confirm("Are you sure you want to clear the entire knowledge base? This will remove all uploaded documents.")) {
            try {
                await deleteKnowledgeBase(KNOWLEDGE_BASE_KEY);
                setKnowledgeBaseFiles([]);
                alert("Knowledge base cleared.");
            } catch (error) {
                 console.error("Error clearing knowledge base:", error);
                 alert("Failed to clear knowledge base.");
            }
        }
    };

    return (
        <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
                 <div className="flex items-center space-x-3">
                    <BookOpenIcon className="h-6 w-6 text-yellow-400"/>
                    <h3 className="text-xl font-bold text-white">LawTutor Knowledge Base</h3>
                 </div>
                 <div className="flex items-center space-x-2">
                    <label htmlFor="kb-upload" className={`cursor-pointer bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300 transition-colors text-sm ${isLoading ? 'opacity-50 cursor-not-allowed' : ''}`}>
                        {isLoading ? 'Processing...' : 'Add Materials'}
                    </label>
                    <input id="kb-upload" type="file" className="sr-only" onChange={handleFileChange} disabled={isLoading} accept=".doc,.docx,.txt,.pdf" multiple />
                    {knowledgeBaseFiles.length > 0 && (
                        <button onClick={clearKnowledgeBase} className="bg-red-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-red-500 transition-colors text-sm">
                            Clear All
                        </button>
                    )}
                 </div>
            </div>
            <div className="bg-gray-800/50 p-4 rounded-lg min-h-[6rem] max-h-48 overflow-y-auto">
                 {isLoading && (
                    <div>
                        <p className="text-sm text-yellow-400 mb-2">Processing {processingFileNames.length} file(s):</p>
                        <ul className="list-disc list-inside text-sm text-gray-300 space-y-1">
                            {processingFileNames.map(name => <li key={name}>{name}</li>)}
                        </ul>
                    </div>
                 )}
                 {!isLoading && knowledgeBaseFiles.length > 0 && (
                    <div>
                        <p className="text-sm text-green-400 mb-2">The knowledge base is active with the following {knowledgeBaseFiles.length} document(s):</p>
                        <ul className="space-y-1">
                            {knowledgeBaseFiles.map(file => 
                                <li key={file.name} className="flex items-center justify-between bg-gray-900/50 p-2 rounded-md">
                                    <span className="truncate text-sm text-gray-300" title={file.name}>{file.name}</span>
                                    <button onClick={() => deleteFile(file.name)} className="text-gray-500 hover:text-red-400 p-1 ml-2 flex-shrink-0" title={`Delete ${file.name}`}>
                                        <TrashIcon className="w-4 h-4" />
                                    </button>
                                </li>
                            )}
                        </ul>
                    </div>
                 )}
                 {!isLoading && knowledgeBaseFiles.length === 0 && (
                    <p className="text-sm text-gray-400">
                        No knowledge base uploaded. Upload materials for the LawTutor to use for answering questions and grading drafts.
                    </p>
                 )}
            </div>
        </div>
    );
};