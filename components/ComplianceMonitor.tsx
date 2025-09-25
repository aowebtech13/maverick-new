import React, { useState, useEffect } from 'react';
import type { Agent, MonitoringConfig, ComplianceReport, GroundingChunk } from '../types';
import { GoogleGenAI } from "@google/genai";
import { useLocalStorage } from '../hooks/useLocalStorage';

// --- Mock Email & Toast Utilities (Inlined for standalone component) ---

// Mock email sending function
const sendEmail = (to: string, subject: string, body: string): Promise<{success: boolean; message: string;}> => {
    console.log("--- SIMULATING EMAIL ---");
    console.log("To:", to);
    console.log("Subject:", subject);
    console.log("Body:", body.substring(0, 100) + '...'); // Log snippet
    console.log("------------------------");

    return new Promise((resolve) => {
        setTimeout(() => {
            if (!to || !to.includes('@')) {
                resolve({ success: false, message: "Invalid recipient email address." });
            } else {
                 resolve({ success: true, message: `Report successfully sent to ${to}` });
            }
        }, 1500);
    });
}

// Toast Notification Component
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
        <div className={`fixed bottom-5 right-5 p-4 rounded-lg text-white shadow-lg border-l-4 ${bgColor} ${borderColor} animate-pulse-once`}>
            {message}
        </div>
    );
};

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });

interface ComplianceMonitorProps {
    agent: Agent;
    onAction: () => void;
    currentUser: string;
}

const ALL_INDUSTRIES = ["Agriculture", "Aviation", "BDC", "Capital Markets", "Consumer Goods & Retail", "Education", "Finance", "Healthcare", "Insurance", "Manufacturing", "Maritime", "Media & Entertainment", "Mining", "Oil & Gas", "Power & Energy", "Real Estate", "Technology", "Telecommunications"];

export const ComplianceMonitor: React.FC<ComplianceMonitorProps> = ({ agent, onAction, currentUser }) => {
    const [config, setConfig] = useLocalStorage<MonitoringConfig>(currentUser, 'compliance-monitor-config', {
        industries: ["Finance", "Technology"],
        jurisdiction: "Nigeria",
        frequency: "Weekly",
        email: currentUser // Default email to current user
    });
    const [reports, setReports] = useLocalStorage<ComplianceReport[]>(currentUser, 'compliance-monitor-reports', []);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [toast, setToast] = useState<{message: string, type: 'success' | 'error'} | null>(null);
    const [includeSources, setIncludeSources] = useState(false);
    
    // Effect to update default email if user changes
    useEffect(() => {
        if (!config.email) {
            setConfig(prev => ({...prev, email: currentUser}));
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentUser]);


    const handleIndustryToggle = (industry: string) => {
        const newIndustries = config.industries.includes(industry)
            ? config.industries.filter(i => i !== industry)
            : [...config.industries, industry];
        setConfig(prev => ({ ...prev, industries: newIndustries }));
    };

    const fetchReport = async () => {
        if (config.industries.length === 0 || !config.jurisdiction) {
            setError("Please select at least one industry and specify a jurisdiction.");
            return;
        }
        
        onAction();
        setIsLoading(true);
        setError(null);

        try {
            const prompt = `You are an expert legal compliance analyst. Your task is to generate a professional, well-formatted report on recent legal updates for specific industries in a given jurisdiction.

**CRITICAL FORMATTING RULES:**
Your entire output MUST be plain text. Do NOT use any markdown formatting (e.g., no asterisks for bolding **, no underscores for italics, no hashtags # for headings). The report must be clean, organized, and ready for professional use.

Follow this exact structure:

1.  For each industry, create a main heading in ALL CAPS, followed by two blank lines. Example:
    FINANCE INDUSTRY


2.  Under each industry heading, list the updates as a numbered list.
3.  Each item in the list should be a specific regulation, bill, or legal development.
4.  After the numbered item, provide a concise, professional explainer in well-structured paragraphs.
5.  Use single blank lines for paragraph breaks within an explainer.

**REPORT DETAILS:**
- **Jurisdiction:** ${config.jurisdiction}
- **Industries:** ${config.industries.join(', ')}
- **Timeframe:** Focus on updates from the last ${config.frequency === 'Daily' ? '24 hours' : (config.frequency === 'Weekly' ? '7 days' : '30 days')}.

Generate the report now.`;
            
            const response = await ai.models.generateContent({
                model: "gemini-2.5-flash",
                contents: prompt,
                config: {
                    tools: [{ googleSearch: {} }],
                },
            });
            
            const newReport: ComplianceReport = {
                id: new Date().toISOString(),
                date: new Date().toLocaleString(),
                content: response.text,
                sources: includeSources ? (response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) : []
            };

            setReports(prev => [newReport, ...prev]);

            // Send email after generating report
            if (config.email) {
                const emailResult = await sendEmail(
                    config.email,
                    `Compliance Report for ${config.jurisdiction} - ${new Date().toLocaleDateString()}`,
                    newReport.content
                );
                // FIX: Map emailResult to the correct toast state shape
                setToast({ message: emailResult.message, type: emailResult.success ? 'success' : 'error' });
            }


        } catch (err) {
            console.error("Error fetching compliance report:", err);
            setError("Failed to fetch the compliance report. The API may be unavailable or the request was malformed. Please try again.");
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <>
            {toast && <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                {/* Left Column: Settings */}
                <div className="md:col-span-1 space-y-6">
                    <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
                        <h3 className="text-xl font-bold text-white mb-4">Monitoring Settings</h3>
                        
                        {/* Industries */}
                        <div>
                            <label className="block text-base font-semibold text-white mb-2">Industries</label>
                            <div className="flex flex-wrap gap-2">
                                {ALL_INDUSTRIES.map(industry => (
                                    <button key={industry} onClick={() => handleIndustryToggle(industry)}
                                        className={`px-3 py-1 text-sm rounded-full transition-colors ${config.industries.includes(industry) ? 'bg-yellow-400 text-gray-900 font-semibold' : 'bg-gray-700 hover:bg-gray-600 text-gray-300'}`}>
                                        {industry}
                                    </button>
                                ))}
                            </div>
                        </div>
                        
                        {/* Jurisdiction */}
                        <div className="mt-4">
                            <label htmlFor="jurisdiction" className="block text-base font-semibold text-white mb-2">Jurisdiction</label>
                            <input type="text" id="jurisdiction" value={config.jurisdiction} onChange={e => setConfig(prev => ({...prev, jurisdiction: e.target.value}))}
                                className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700"/>
                        </div>

                        {/* Frequency */}
                        <div className="mt-4">
                            <label htmlFor="frequency" className="block text-base font-semibold text-white mb-2">Report Frequency</label>
                            <select id="frequency" value={config.frequency} onChange={e => setConfig(prev => ({...prev, frequency: e.target.value as MonitoringConfig['frequency']}))}
                                className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 appearance-none">
                                <option>Daily</option>
                                <option>Weekly</option>
                                <option>Monthly</option>
                            </select>
                        </div>

                        {/* Email */}
                        <div className="mt-4">
                            <label htmlFor="email" className="block text-base font-semibold text-white mb-2">Send Reports To (Email)</label>
                            <input type="email" id="email" value={config.email} onChange={e => setConfig(prev => ({...prev, email: e.target.value}))} placeholder="e.g., user@legaleagle.com"
                                className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700"/>
                        </div>
                        
                        {/* Include Sources Checkbox */}
                        <div className="mt-4 flex items-center">
                            <input
                                type="checkbox"
                                id="include-sources"
                                checked={includeSources}
                                onChange={(e) => setIncludeSources(e.target.checked)}
                                className="h-4 w-4 rounded border-gray-600 text-yellow-400 focus:ring-yellow-500 bg-gray-700"
                            />
                            <label htmlFor="include-sources" className="ml-2 block text-sm text-gray-300">
                                Include sources in report
                            </label>
                        </div>
                    </div>
                    <button onClick={fetchReport} disabled={isLoading} className="w-full bg-yellow-400 text-gray-900 font-bold py-3 px-4 rounded-lg hover:bg-yellow-300 transition-colors duration-200 disabled:bg-gray-600 disabled:cursor-not-allowed flex items-center justify-center space-x-2">
                        {isLoading ? (
                            <>
                                <svg className="animate-spin h-5 w-5 text-gray-900" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                </svg>
                                <span>Checking for updates...</span>
                            </>
                        ) : (
                            <span>Check for Updates Now</span>
                        )}
                    </button>
                </div>

                {/* Right Column: Reports */}
                <div className="md:col-span-2">
                    <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl h-full">
                        <h3 className="text-xl font-bold text-white mb-4">Compliance Reports</h3>
                        {error && <div className="p-3 bg-red-900/50 border border-red-500/50 text-red-300 rounded-lg mb-4">{error}</div>}
                        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
                            {!isLoading && reports.length === 0 && (
                                <div className="text-center py-12 text-gray-500">
                                    <p>No reports generated yet.</p>
                                    <p>Click "Check for Updates Now" to generate your first report.</p>
                                </div>
                            )}
                            {reports.map(report => (
                                <div key={report.id} className="bg-gray-800/50 p-4 rounded-lg">
                                    <p className="text-sm font-semibold text-yellow-400 mb-2">Report Generated: {report.date}</p>
                                    <pre className="text-gray-300 whitespace-pre-wrap font-sans text-sm">{report.content}</pre>
                                    {report.sources.length > 0 && (
                                        <div className="mt-4 border-t border-gray-700 pt-3">
                                            <h4 className="font-semibold text-white text-sm mb-2">Sources:</h4>
                                            <ul className="list-disc list-inside space-y-1">
                                                {/* FIX: Handle potentially undefined uri and title from grounding chunks */}
                                                {report.sources.map((source, index) => {
                                                    if (!source.web?.uri) return null;
                                                    return (
                                                        <li key={index} className="text-sm text-gray-400 hover:text-yellow-400 truncate">
                                                            <a href={source.web.uri} target="_blank" rel="noopener noreferrer" title={source.web.title || source.web.uri}>
                                                            {source.web.title || source.web.uri}
                                                            </a>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </>
    );
};