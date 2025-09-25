import React, { useState } from 'react';
import type { Agent, SocialPost, SocialPostBrief, SocialPostDraft } from '../types';
import { GoogleGenAI } from "@google/genai";
import saveAs from 'file-saver';
import { PlusIcon } from './IconComponents';
import { useLocalStorage } from '../hooks/useLocalStorage';

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });

// --- Helper Components ---
const LoadingView: React.FC<{ message: string }> = ({ message }) => (
    <div className="flex flex-col items-center justify-center h-full text-center p-8 bg-[#112240] rounded-xl border-2 border-dashed border-gray-700/50">
        <svg className="animate-spin h-8 w-8 text-yellow-400 mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <h3 className="text-xl font-bold text-white">{message}</h3>
        <p className="text-gray-400">The AI is working its magic...</p>
    </div>
);

const ErrorView: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => (
    <div className="flex flex-col items-center justify-center h-full text-center p-8 bg-red-900/20 rounded-xl border-2 border-dashed border-red-500/50">
         <h3 className="text-xl font-bold text-red-300">An Error Occurred</h3>
        <p className="text-red-400/80 mt-2 mb-6">{message}</p>
        <button onClick={onRetry} className="bg-yellow-400 text-gray-900 font-bold py-2 px-6 rounded-lg hover:bg-yellow-300 transition-colors">
            Try Again
        </button>
    </div>
);


// --- Workflow Stage Components ---

const ContentBriefForm: React.FC<{
    onSubmit: (brief: SocialPostBrief) => void;
    onCancel: () => void;
    isLoading: boolean;
}> = ({ onSubmit, onCancel, isLoading }) => {
    const [brief, setBrief] = useState<SocialPostBrief>({
        topic: '',
        jurisdiction: 'Nigeria',
        contentType: 'Legal Explainer',
        tone: 'Professional',
        context: ''
    });

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSubmit(brief);
    };

    return (
        <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl animate-fade-in">
            <h3 className="text-xl font-bold text-white mb-4">Step 1: Create a Content Brief</h3>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label htmlFor="topic" className="block text-sm font-semibold text-gray-300 mb-1">Topic</label>
                    <input type="text" id="topic" value={brief.topic} onChange={e => setBrief(b => ({...b, topic: e.target.value}))} required
                        className="w-full bg-gray-800 text-white p-2 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600"/>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                        <label htmlFor="jurisdiction" className="block text-sm font-semibold text-gray-300 mb-1">Jurisdiction</label>
                        <input type="text" id="jurisdiction" value={brief.jurisdiction} onChange={e => setBrief(b => ({...b, jurisdiction: e.target.value}))} required
                        className="w-full bg-gray-800 text-white p-2 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600"/>
                    </div>
                    <div>
                        <label htmlFor="content-type" className="block text-sm font-semibold text-gray-300 mb-1">Content Type</label>
                        <select id="content-type" value={brief.contentType} onChange={e => setBrief(b => ({...b, contentType: e.target.value}))}
                            className="w-full bg-gray-800 text-white p-2 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600">
                            <option>Legal Explainer</option><option>News Update</option><option>Case Study</option><option>Opinion Piece</option>
                        </select>
                    </div>
                     <div>
                        <label htmlFor="tone" className="block text-sm font-semibold text-gray-300 mb-1">Tone of Voice</label>
                        <select id="tone" value={brief.tone} onChange={e => setBrief(b => ({...b, tone: e.target.value}))}
                            className="w-full bg-gray-800 text-white p-2 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600">
                            <option>Professional</option><option>Authoritative</option><option>Approachable</option><option>Formal</option>
                        </select>
                    </div>
                </div>
                <div>
                    <label htmlFor="context" className="block text-sm font-semibold text-gray-300 mb-1">Optional Context</label>
                    <textarea id="context" value={brief.context} onChange={e => setBrief(b => ({...b, context: e.target.value}))} rows={4}
                        className="w-full bg-gray-800 text-white p-2 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600"
                        placeholder="Paste an article link, notes, or specific points to include..."/>
                </div>
                <div className="flex justify-end space-x-3 pt-2">
                    <button type="button" onClick={onCancel} className="bg-gray-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-gray-500">Cancel</button>
                    <button type="submit" disabled={isLoading} className="bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300 disabled:bg-gray-500">
                        {isLoading ? 'Generating...' : 'Generate Drafts'}
                    </button>
                </div>
            </form>
        </div>
    );
};


const DraftReview: React.FC<{
    post: SocialPost;
    onSelect: (index: number) => void;
}> = ({ post, onSelect }) => (
    <div className="animate-fade-in">
        <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl mb-6">
            <h3 className="text-xl font-bold text-white">Step 2: Review & Select a Draft</h3>
            <p className="text-gray-400 text-sm mt-1">The AI has generated three options based on your brief. Choose one to refine.</p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {post.drafts.map((draft, index) => (
                <div key={index} className="bg-gray-800/60 p-4 rounded-lg border border-gray-700/50 flex flex-col">
                    <div className="flex-grow max-h-80 overflow-y-auto pr-2">
                        <pre className="text-sm text-gray-300 whitespace-pre-wrap font-sans">{draft.text}</pre>
                        <p className="text-sm text-blue-400 mt-4">{draft.hashtags}</p>
                    </div>
                    <button onClick={() => onSelect(index)} className="w-full mt-4 bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300">
                        Select & Refine
                    </button>
                </div>
            ))}
        </div>
    </div>
);

const FinalPost: React.FC<{
    post: SocialPost;
    onTextChange: (text: string) => void;
    onGenerateImage: () => void;
    onSave: () => void;
    onDelete: () => void;
}> = ({ post, onTextChange, onGenerateImage, onSave, onDelete }) => {
    const isImageLoading = post.status === 'generating_image_prompt' || post.status === 'generating_image';
    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 animate-fade-in">
            {/* Left Column: Text & Actions */}
            <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl flex flex-col">
                <h3 className="text-xl font-bold text-white mb-2">Step 3: Finalize Your Post</h3>
                <p className="text-gray-400 text-sm mb-4">Edit the text and generate a supporting image.</p>
                <textarea
                    value={post.finalText ?? ''}
                    onChange={e => onTextChange(e.target.value)}
                    className="w-full flex-grow bg-gray-800 text-white p-3 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600 resize-none"
                />
                <div className="mt-4 border-t border-gray-700/50 pt-4 flex space-x-3">
                    <button onClick={onDelete} className="bg-red-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-red-500">Discard</button>
                    <button onClick={onSave} className="bg-green-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-green-500 flex-grow">Save Post</button>
                </div>
            </div>

            {/* Right Column: Image Generation */}
            <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl flex flex-col">
                <h3 className="text-xl font-bold text-white mb-4">Enhance with an Image</h3>
                <div className="aspect-[16/9] bg-gray-800 rounded-md flex items-center justify-center relative overflow-hidden">
                    {isImageLoading && <LoadingView message={post.status === 'generating_image' ? 'Creating image...' : 'Thinking of a prompt...'} />}
                    {!isImageLoading && post.imageUrl && <img src={post.imageUrl} alt={post.imagePrompt ?? 'Generated visual'} className="w-full h-full object-cover" />}
                     {!isImageLoading && !post.imageUrl && <p className="text-gray-500">Your image will appear here</p>}
                </div>
                {post.imagePrompt && !isImageLoading && (
                    <p className="text-xs text-center text-gray-400 mt-2 italic">Prompt: "{post.imagePrompt}"</p>
                )}
                <div className="mt-4 flex space-x-3">
                    <button onClick={onGenerateImage} disabled={isImageLoading} className="w-full bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300 disabled:bg-gray-500">
                        {isImageLoading ? 'Generating...' : post.imageUrl ? 'Regenerate Image' : 'Generate Image'}
                    </button>
                    {post.imageUrl && <button onClick={() => saveAs(post.imageUrl!, 'post-image.png')} className="bg-gray-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-gray-500">Download</button>}
                </div>
            </div>
        </div>
    );
};


// --- Main Component ---
interface SocialMediaManagerProps {
    agent: Agent;
    onAction: () => void;
    currentUser: string;
}

export const SocialMediaManager: React.FC<SocialMediaManagerProps> = ({ agent, onAction, currentUser }) => {
    const [pastPosts, setPastPosts] = useLocalStorage<SocialPost[]>(currentUser, `smm-posts-${agent.id}`, []);
    const [currentPost, setCurrentPost] = useState<SocialPost | null>(null);

    const updateCurrentPost = (updates: Partial<SocialPost>) => {
        setCurrentPost(prev => (prev ? { ...prev, ...updates } : null));
    };

    const handleCreateNew = () => {
        onAction();
        setCurrentPost({
            id: new Date().toISOString(),
            status: 'brief',
            brief: { topic: '', jurisdiction: 'Nigeria', contentType: 'Legal Explainer', tone: 'Professional', context: '' },
            drafts: [],
            selectedDraftIndex: null,
            finalText: null,
            imagePrompt: null,
            imageUrl: null,
            sources: [],
            createdAt: new Date().toISOString()
        });
    };

    const handleBriefSubmit = async (brief: SocialPostBrief) => {
        updateCurrentPost({ brief, status: 'drafting' });
        try {
            const prompt = `You are an expert social media strategist for law firms. Based on the following brief, generate 3 distinct, high-quality LinkedIn posts.
Brief:
- Topic: ${brief.topic}
- Jurisdiction: ${brief.jurisdiction}
- Content Type: ${brief.contentType}
- Tone: ${brief.tone}
- Optional Context: ${brief.context || 'None'}

Use Google Search for current, accurate information. Structure your response clearly. For each draft, use this exact format:
<DRAFT>
<TEXT>
[The full text of the post here]
</TEXT>
<HASHTAGS>
[A space-separated list of hashtags here, like #law #tech #AI]
</HASHTAGS>
</DRAFT>
Do not include any other text or explanation.`;

            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
                config: { tools: [{ googleSearch: {} }] }
            });

            const parsedDrafts: SocialPostDraft[] = [];
            const draftRegex = /<DRAFT>([\s\S]*?)<\/DRAFT>/g;
            let match;
            while ((match = draftRegex.exec(response.text)) !== null) {
                const content = match[1];
                const textMatch = /<TEXT>([\s\S]*?)<\/TEXT>/.exec(content);
                const hashtagsMatch = /<HASHTAGS>([\s\S]*?)<\/HASHTAGS>/.exec(content);
                if (textMatch && hashtagsMatch) {
                    parsedDrafts.push({ text: textMatch[1].trim(), hashtags: hashtagsMatch[1].trim() });
                }
            }

            if (parsedDrafts.length === 0) throw new Error("AI response could not be parsed into drafts.");

            updateCurrentPost({ drafts: parsedDrafts, sources: response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [], status: 'review' });
        } catch (error: any) {
            console.error(error);
            updateCurrentPost({ status: 'failed', error: error.message || 'Failed to generate drafts.' });
        }
    };
    
    const handleSelectDraft = (index: number) => {
        if (!currentPost) return;
        const selectedDraft = currentPost.drafts[index];
        const finalText = `${selectedDraft.text}\n\n${selectedDraft.hashtags}`;
        updateCurrentPost({ selectedDraftIndex: index, finalText, status: 'completed' });
    };

    const handleGenerateImage = async () => {
        if (!currentPost?.finalText) return;
        onAction(); // Count as a separate action
        updateCurrentPost({ status: 'generating_image_prompt' });
        try {
            // Step 1: Generate prompt
            const promptGenResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: `You are a creative visual director. Analyze this LinkedIn post and generate a short, descriptive, artistic prompt for an AI image generator to create a 16:9 image. Post: "${currentPost.finalText}"`,
            });
            const imagePrompt = promptGenResponse.text.trim();
            updateCurrentPost({ imagePrompt, status: 'generating_image' });

            // Step 2: Generate image
            const imageResponse = await ai.models.generateImages({
                model: 'imagen-4.0-generate-001',
                prompt: imagePrompt,
                config: { numberOfImages: 1, outputMimeType: 'image/png', aspectRatio: '16:9' }
            });
            const base64Image = imageResponse.generatedImages[0].image.imageBytes;
            const imageUrl = `data:image/png;base64,${base64Image}`;
            updateCurrentPost({ imageUrl, status: 'completed' });

        } catch (error: any) {
            console.error(error);
            updateCurrentPost({ status: 'completed', error: 'Image generation failed.' }); // Don't fail the whole post
        }
    };

    const handleSavePost = () => {
        if (!currentPost) return;
        setPastPosts(prev => [currentPost, ...prev]);
        setCurrentPost(null);
    };

    const handleCancel = () => setCurrentPost(null);
    const handleDelete = () => setCurrentPost(null);

    const renderCurrentState = () => {
        if (!currentPost) return null;
        switch (currentPost.status) {
            case 'brief': return <ContentBriefForm onSubmit={handleBriefSubmit} onCancel={handleCancel} isLoading={false} />;
            case 'drafting': return <LoadingView message="Generating drafts..." />;
            case 'review': return <DraftReview post={currentPost} onSelect={handleSelectDraft} />;
            case 'failed': return <ErrorView message={currentPost.error!} onRetry={() => handleBriefSubmit(currentPost.brief)} />;
            case 'completed':
            case 'generating_image':
            case 'generating_image_prompt':
                return <FinalPost 
                    post={currentPost}
                    onTextChange={text => updateCurrentPost({ finalText: text })}
                    onGenerateImage={handleGenerateImage}
                    onSave={handleSavePost}
                    onDelete={handleDelete}
                />;
        }
    };

    return (
        <div className="space-y-8">
            {renderCurrentState()}

            {!currentPost && (
                <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
                    <div className="flex justify-between items-center mb-4">
                        <h3 className="text-xl font-bold text-white">Post History</h3>
                        <button onClick={handleCreateNew} className="flex items-center space-x-2 bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300">
                            <PlusIcon className="w-5 h-5" /><span>Create New Post</span>
                        </button>
                    </div>
                    {pastPosts.length === 0 ? (
                        <p className="text-gray-500 text-center py-8">No posts created yet. Click "Create New Post" to start.</p>
                    ) : (
                        <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-2">
                           {pastPosts.map(p => (
                               <div key={p.id} className="bg-gray-800/60 p-4 rounded-lg">
                                   <p className="font-semibold text-white truncate">{p.brief.topic}</p>
                                   <p className="text-xs text-gray-400">{new Date(p.createdAt).toLocaleString()}</p>
                                   <pre className="text-sm text-gray-300 whitespace-pre-wrap font-sans mt-2 p-2 bg-gray-900/50 rounded-md max-h-28 overflow-y-auto">{p.finalText}</pre>
                               </div>
                           ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
