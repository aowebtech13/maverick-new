import React, { useState, useEffect } from 'react';
import type { Agent, Case, Proceeding, Task, CounselRole, ClientUpdate } from '../types';
import { GoogleGenAI, Type } from "@google/genai";
import { PlusIcon, TrashIcon, BellIcon, EnvelopeIcon, CheckCircleIcon } from './IconComponents';
import { useLocalStorage } from '../hooks/useLocalStorage';
import saveAs from 'file-saver';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } from 'docx';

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
                 resolve({ success: true, message: `Email successfully sent to ${to}` });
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
        <div className={`fixed bottom-5 right-5 z-50 p-4 rounded-lg text-white shadow-lg border-l-4 ${bgColor} ${borderColor} animate-pulse-once`}>
            {message}
        </div>
    );
};

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });

const COUNSEL_ROLES: CounselRole[] = ["Claimant's Counsel", "Defendant's Counsel", "Watching Brief"];

const downloadReportAsDocx = (reportContent: string, caseName: string) => {
    const paragraphs = reportContent.split('\n').map(text => {
        const isHeading = text === text.toUpperCase() && text.trim() !== '' && !text.includes(':');
        return new Paragraph({
            children: [new TextRun(text)],
            heading: isHeading ? HeadingLevel.HEADING_2 : undefined,
            alignment: isHeading ? AlignmentType.CENTER : AlignmentType.JUSTIFIED,
            spacing: { after: isHeading ? 200 : 100 }
        });
    });

    const doc = new Document({
        sections: [{
            properties: {},
            children: [
                new Paragraph({ text: `Case Report: ${caseName}`, heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER }),
                ...paragraphs
            ],
        }],
    });

    Packer.toBlob(doc).then(blob => {
        saveAs(blob, `Case-Report-${caseName.replace(/\s+/g, '_')}.docx`);
    });
};


// --- Case Manager Main Component ---
interface CaseManagerProps {
    agent: Agent;
    onAction: () => void;
    currentUser: string;
}

export const CaseManager: React.FC<CaseManagerProps> = ({ agent, onAction, currentUser }) => {
    const [cases, setCases] = useLocalStorage<Case[]>(currentUser, 'case-manager-cases', []);
    const [activeCaseId, setActiveCaseId] = useLocalStorage<string | null>(currentUser, 'case-manager-active-id', null);
    const [isLoading, setIsLoading] = useState(false);
    const [loadingMessage, setLoadingMessage] = useState('');
    const [toast, setToast] = useState<{message: string, type: 'success' | 'error'} | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeTab, setActiveTab] = useState<'proceedings' | 'tasks' | 'client' | 'reporting' | 'settings'>('proceedings');
    
    // New state for editable client update
    const [editableUpdateContent, setEditableUpdateContent] = useState('');

    const [reportStartDate, setReportStartDate] = useState('');
    const [reportEndDate, setReportEndDate] = useState('');
    const [generatedReport, setGeneratedReport] = useState<string | null>(null);
    const [editingProceedingId, setEditingProceedingId] = useState<string | null>(null);
    
    const activeCase = cases.find(c => c.id === activeCaseId);
    
    // Effect to update the editable content when the case or its updates change
    useEffect(() => {
        if (activeCase?.clientUpdates && activeCase.clientUpdates.length > 0) {
            setEditableUpdateContent(activeCase.clientUpdates[0].content);
        } else {
            setEditableUpdateContent('');
        }
    }, [activeCase]);

    // One-time migration effect for old data structures
    useEffect(() => {
        let needsUpdate = false;
        const migratedCases = cases.map((c: any) => {
            const newCase = {...c};
            if (c.clientUpdate !== undefined) {
                needsUpdate = true;
                newCase.clientUpdates = c.clientUpdates || [];
                 if (typeof c.clientUpdate === 'string' && c.clientUpdate) {
                    newCase.clientUpdates.unshift({
                        id: `migrated-${Date.now()}`,
                        date: new Date().toISOString().split('T')[0],
                        content: c.clientUpdate,
                    });
                }
                delete newCase.clientUpdate;
            }
             if (!c.clientUpdates) {
                needsUpdate = true;
                newCase.clientUpdates = [];
            }
             if (!c.team) {
                needsUpdate = true;
                newCase.team = [];
            }
            return newCase;
        });

        if (needsUpdate) {
            setCases(migratedCases);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);


    useEffect(() => {
        if (!activeCaseId && cases.length > 0) {
            setActiveCaseId(cases[0].id);
        }
         if (cases.length === 0) {
            setActiveCaseId(null);
        }
    }, [cases, activeCaseId, setActiveCaseId]);

    const addCase = (name: string, counselRole: CounselRole) => {
        const newCase: Case = {
            id: new Date().toISOString(), name, counselRole, clientEmail: '',
            proceedings: [], tasks: [], clientUpdates: [],
            reminderConfig: { email: '', slack: '' },
            team: [],
        };
        const updatedCases = [newCase, ...cases];
        setCases(updatedCases);
        setActiveCaseId(newCase.id);
    };

    const deleteCase = (id: string) => {
        if (!window.confirm("Are you sure you want to delete this case and all its data?")) return;
        const updatedCases = cases.filter(c => c.id !== id);
        setCases(updatedCases);
        if (activeCaseId === id) {
            setActiveCaseId(updatedCases.length > 0 ? updatedCases[0].id : null);
        }
    };

    const updateActiveCase = (updates: Partial<Case>) => {
        setCases(currentCases =>
            currentCases.map(c =>
                c.id === activeCaseId ? { ...c, ...updates } : c
            )
        );
    };

    const addProceeding = async (proceeding: Omit<Proceeding, 'id'>) => {
        if (!activeCaseId) return;
        onAction(); // Decrement usage for the entire multi-step action
        setIsLoading(true);

        const newProceeding: Proceeding = { ...proceeding, id: new Date().toISOString() };
        let generatedTasks: Task[] = [];
        let generatedUpdate: ClientUpdate | null = null;

        const currentCase = cases.find(c => c.id === activeCaseId)!;
        let updatedTeam = [...currentCase.team];
        if (newProceeding.attendingCounsel && !updatedTeam.includes(newProceeding.attendingCounsel)) {
            updatedTeam.push(newProceeding.attendingCounsel);
        }

        const fullHistory = [...currentCase.proceedings, newProceeding]
            .map(p => `On ${p.date}, the summary was: "${p.summary}". ${p.nextAdjournmentDate ? `Adjourned to ${p.nextAdjournmentDate} for ${p.adjournmentPurpose}.` : ''}`)
            .join('\n');

        // Step 1: Generate tasks if applicable
        if (newProceeding.nextAdjournmentDate && newProceeding.adjournmentPurpose) {
            setLoadingMessage('Generating intelligent tasks...');
            try {
                const taskPrompt = `You are an expert legal case manager. A lawyer, acting as ${currentCase.counselRole}, needs a task list. Based on the case history and latest adjournment, create a detailed checklist of tasks with deadlines to complete before ${newProceeding.nextAdjournmentDate}. Case History: ${fullHistory}`;
                const taskResponse = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: taskPrompt, config: { responseMimeType: "application/json", responseSchema: { type: Type.OBJECT, properties: { tasks: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { text: { type: Type.STRING }, deadline: { type: Type.STRING, description: 'YYYY-MM-DD format' } } } } } } } });
                const result = JSON.parse(taskResponse.text);
                generatedTasks = result.tasks.map((t: any) => ({ id: `task-${Date.now()}-${Math.random()}`, text: t.text, deadline: t.deadline, completed: false }));
            } catch (error) {
                console.error("Failed to generate tasks:", error);
                setToast({ message: "AI failed to generate tasks. Proceeding was logged, but tasks were not created.", type: 'error'});
            }
        }
        
        // Step 2: Generate Client/Team Update
        setLoadingMessage('Generating client & team update...');
        try {
            const updatePrompt = `You are a professional lawyer acting as ${currentCase.counselRole}. Based on the latest court proceeding, write a concise, clear update report suitable for both the client and internal team members. Maintain a professional tone. Today's Proceeding Summary: "${newProceeding.summary}". ${newProceeding.nextAdjournmentDate ? `The matter was adjourned to ${newProceeding.nextAdjournmentDate} for ${newProceeding.adjournmentPurpose}.` : ''}`;
            const updateResponse = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: updatePrompt });
            generatedUpdate = { id: new Date().toISOString(), date: new Date().toISOString().split('T')[0], content: updateResponse.text };
        } catch (error) {
             console.error("Failed to generate client update:", error);
             setToast({ message: "AI failed to generate the client update.", type: 'error'});
        }

        // Step 3: Update state with all new information
        setCases(currentCases => currentCases.map(c => {
            if (c.id === activeCaseId) {
                return {
                    ...c,
                    team: updatedTeam,
                    proceedings: [...c.proceedings, newProceeding],
                    tasks: generatedTasks.length > 0 ? generatedTasks : c.tasks,
                    clientUpdates: generatedUpdate ? [generatedUpdate, ...c.clientUpdates] : c.clientUpdates,
                };
            }
            return c;
        }));
        
        setLoadingMessage('');
        setIsLoading(false);
        setToast({ message: "Proceeding logged, tasks and client update generated!", type: 'success' });
    };

    const updateProceeding = (updatedProceeding: Proceeding) => {
        if (!activeCase) return;
        const updatedProceedings = activeCase.proceedings.map(p =>
            p.id === updatedProceeding.id ? updatedProceeding : p
        );
        updateActiveCase({ proceedings: updatedProceedings });
        setEditingProceedingId(null); // Exit editing mode
        setToast({ message: "Proceeding updated successfully.", type: 'success' });
    };

    const deleteProceeding = (proceedingId: string) => {
        if (!activeCase || !window.confirm("Are you sure you want to delete this proceeding?")) return;
        const updatedProceedings = activeCase.proceedings.filter(p => p.id !== proceedingId);
        updateActiveCase({ proceedings: updatedProceedings });
        setToast({ message: "Proceeding deleted.", type: 'success' });
    };


    const addManualTask = (task: Omit<Task, 'id' | 'completed'>) => {
        if (!activeCase) return;
        const newTask: Task = { ...task, id: `manual-${Date.now()}`, completed: false };
        updateActiveCase({ tasks: [...activeCase.tasks, newTask] });
    };

    const assignTask = (taskId: string, assignedTo: string) => {
        if (!activeCase) return;
        const updatedTasks = activeCase.tasks.map(t => t.id === taskId ? { ...t, assignedTo } : t);
        updateActiveCase({ tasks: updatedTasks });
    };

    const toggleTask = (taskId: string) => {
        if (!activeCase) return;
        const updatedTasks = activeCase.tasks.map(t => t.id === taskId ? { ...t, completed: !t.completed } : t);
        updateActiveCase({ tasks: updatedTasks });
    };
    
    const handleSendClientUpdate = async () => {
        if (!activeCase || !editableUpdateContent || !activeCase.clientEmail) {
            setToast({ message: "Client email or update content is missing.", type: 'error'});
            return;
        }
        const result = await sendEmail(activeCase.clientEmail, `Update on Case: ${activeCase.name}`, editableUpdateContent);
        setToast({ message: result.message, type: result.success ? 'success' : 'error' });
    };

    const handleSendReminders = async () => {
        if (!activeCase || !activeCase.reminderConfig.email) {
            setToast({ message: "Reminder email address is not configured.", type: 'error' });
            return;
        }
        const openTasks = activeCase.tasks.filter(t => !t.completed);
        if (openTasks.length === 0) {
            setToast({ message: "No open tasks to send reminders for.", type: 'success' });
            return;
        }
        const body = `Hi Team,\n\nThis is a reminder for the upcoming tasks for case: ${activeCase.name}.\n\n` + openTasks.map(t => `- ${t.text} (Due: ${t.deadline}) ${t.assignedTo ? `[Assigned to: ${t.assignedTo}]` : ''}`).join('\n') + `\n\nBest regards,\nMavericksAI Case Manager`;
        const result = await sendEmail(activeCase.reminderConfig.email, `Task Reminders for Case: ${activeCase.name}`, body);
        setToast({ message: result.message, type: result.success ? 'success' : 'error' });
    };
    
    const handleGenerateReport = async () => {
        if (!activeCase || !reportStartDate || !reportEndDate) {
            setToast({ message: "Please select a valid date range.", type: 'error' });
            return;
        }
        onAction();
        setIsLoading(true);
        setLoadingMessage('Generating comprehensive case report...');
        setGeneratedReport(null);
        try {
            const startDate = new Date(reportStartDate);
            const endDate = new Date(reportEndDate);
            endDate.setHours(23, 59, 59, 999);
            const filteredProceedings = activeCase.proceedings.filter(p => {
                const proceedingDate = new Date(p.date);
                return proceedingDate >= startDate && proceedingDate <= endDate;
            });
            if (filteredProceedings.length === 0) {
                setToast({ message: "No proceedings found in the selected date range.", type: 'error' });
                setIsLoading(false);
                return;
            }
            const history = filteredProceedings.map(p => `On ${new Date(p.date).toLocaleDateString()}: "${p.summary}". ${p.nextAdjournmentDate ? `Adjourned to ${p.nextAdjournmentDate} for ${p.adjournmentPurpose}.` : ''}`).join('\n');
            const prompt = `You are an expert legal secretary. Your task is to generate a professional and comprehensive case progress report.

**Case Details:**
- Case Name/Number: ${activeCase.name}
- Our Role: ${activeCase.counselRole}
- Reporting Period: ${reportStartDate} to ${reportEndDate}

**Instructions:**
Based on the following log of proceedings, create a formal report. The report should be well-structured, clear, and written in professional legal language. It should include the following sections:
1.  **INTRODUCTION:** A brief overview of the case and the purpose of the report.
2.  **SUMMARY OF PROCEEDINGS:** A chronological account of what happened during the reporting period.
3.  **KEY DEVELOPMENTS & MILESTONES:** Highlight any significant progress, rulings, or events.
4.  **CURRENT STATUS & NEXT STEPS:** A summary of where the case currently stands and what the immediate future actions are.
5.  **CONCLUSION:** A brief concluding remark.

Your output must be plain text only, with no markdown. Use ALL CAPS for section headings.

--- LOG OF PROCEEDINGS ---
${history}
--- END LOG ---`;
            const response = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: prompt });
            setGeneratedReport(response.text);
        } catch (error) {
            console.error("Failed to generate report:", error);
            setToast({ message: "AI failed to generate the report. Please try again.", type: 'error' });
        } finally {
            setIsLoading(false);
            setLoadingMessage('');
        }
    };

    const filteredCases = cases.filter(c => c.name.toLowerCase().includes(searchQuery.toLowerCase()));

    if (cases.length === 0) {
        return (
            <div className="p-8 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl text-center">
                <h3 className="text-xl font-bold text-white mb-4">No cases found.</h3>
                <p className="text-gray-400 mb-6">Add your first case to get started.</p>
                <div className="max-w-md mx-auto">
                    <NewCaseForm onAddCase={addCase} />
                </div>
            </div>
        );
    }
    
    const TabButton: React.FC<{tabId: any, children: React.ReactNode}> = ({tabId, children}) => (
        <button onClick={() => setActiveTab(tabId)}
            className={`px-4 py-2 text-sm font-semibold capitalize transition-colors ${activeTab === tabId ? 'border-b-2 border-yellow-400 text-white' : 'text-gray-400 hover:text-white'}`}>
            {children}
        </button>
    );

    return (
        <>
        {toast && <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[75vh]">
            <div className="lg:col-span-3 flex flex-col space-y-4">
                <div className="p-4 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl flex-1 flex flex-col">
                     <h3 className="text-lg font-bold text-white mb-2 px-2">Cases</h3>
                     <div className="px-2 mb-2">
                        <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search cases..."
                            className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                     </div>
                     <NewCaseForm onAddCase={addCase} />
                     <div className="mt-2 flex-1 overflow-y-auto space-y-2 pr-1">
                        {filteredCases.map(c => (
                            <div key={c.id} onClick={() => setActiveCaseId(c.id)}
                                className={`p-3 rounded-lg cursor-pointer flex justify-between items-start transition-colors ${activeCaseId === c.id ? 'bg-yellow-400/10' : 'hover:bg-gray-700/50'}`}>
                                <div className="flex-1 overflow-hidden">
                                    <p className="font-semibold truncate text-white">{c.name}</p>
                                    <p className={`text-xs ${activeCaseId === c.id ? 'text-yellow-400' : 'text-gray-400'}`}>{c.counselRole}</p>
                                </div>
                                <button onClick={(e) => { e.stopPropagation(); deleteCase(c.id);}} className="text-gray-500 hover:text-red-500 ml-2 flex-shrink-0">
                                    <TrashIcon className="w-5 h-5"/>
                                </button>
                            </div>
                        ))}
                     </div>
                </div>
            </div>

            <div className="lg:col-span-9 flex flex-col p-4 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
                 <div className="flex-shrink-0">
                    <h3 className="text-xl font-bold text-white truncate" title={activeCase?.name}>{activeCase?.name || "No Case Selected"}</h3>
                     <div className="flex space-x-2 border-b-2 border-gray-700/50 mt-2">
                        <TabButton tabId="proceedings">Proceedings</TabButton>
                        <TabButton tabId="tasks">Tasks & Reminders</TabButton>
                        <TabButton tabId="client">Client Center</TabButton>
                        <TabButton tabId="reporting">Reporting</TabButton>
                        <TabButton tabId="settings">Settings</TabButton>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto mt-4 pr-2">
                    {isLoading && <div className="text-center text-yellow-400">{loadingMessage}</div>}
                    {activeTab === 'proceedings' && (
                        <div className="space-y-6">
                            <ProceedingLogger onAddProceeding={addProceeding} team={activeCase?.team || []} />
                            <div>
                                <h3 className="text-lg font-bold text-white mb-2">Case History</h3>
                                <div className="space-y-3">
                                    {activeCase && activeCase.proceedings.length > 0 ? (
                                        [...activeCase.proceedings].sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime()).map(p => (
                                            p.id === editingProceedingId ? (
                                                <EditProceedingForm 
                                                    key={p.id}
                                                    proceeding={p}
                                                    team={activeCase.team}
                                                    onSave={updateProceeding}
                                                    onCancel={() => setEditingProceedingId(null)}
                                                />
                                            ) : (
                                            <div key={p.id} className="text-sm bg-gray-800/60 p-3 rounded-lg group">
                                                <div className="flex justify-between items-start">
                                                    <p className="font-semibold text-yellow-400">{new Date(p.date).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</p>
                                                    <div className="opacity-0 group-hover:opacity-100 transition-opacity flex space-x-2">
                                                        <button onClick={() => setEditingProceedingId(p.id)} className="text-xs text-blue-400 hover:underline">Edit</button>
                                                        <button onClick={() => deleteProceeding(p.id)} className="text-xs text-red-400 hover:underline">Delete</button>
                                                    </div>
                                                </div>
                                                <p className="text-gray-300 whitespace-pre-wrap mt-1">{p.summary}</p>
                                                {p.attendingCounsel && <p className="text-xs text-gray-400 mt-2 font-semibold">Attended by: {p.attendingCounsel}</p>}
                                                {p.nextAdjournmentDate && <p className="text-xs text-gray-400 mt-2">Next Date: {p.nextAdjournmentDate} for {p.adjournmentPurpose}</p>}
                                            </div>
                                            )
                                        ))
                                    ) : (
                                        <p className="text-gray-500 text-sm text-center py-4">No proceedings logged for this case.</p>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                    {activeTab === 'tasks' && activeCase && (
                         <div className="space-y-6">
                             <div>
                                <h3 className="text-lg font-bold text-white mb-2">Task List</h3>
                                <div className="space-y-2">
                                    {activeCase.tasks.length > 0 ? (
                                        activeCase.tasks.map(task => (
                                        <div key={task.id} className="flex items-start space-x-3 bg-gray-800/60 p-3 rounded-md">
                                            <input type="checkbox" checked={task.completed} onChange={() => toggleTask(task.id)} className="mt-1 h-4 w-4 rounded border-gray-600 text-yellow-400 focus:ring-yellow-500 bg-gray-700 flex-shrink-0" />
                                            <div className="flex-grow">
                                                <p className={`text-sm ${task.completed ? 'line-through text-gray-500' : 'text-gray-200'}`}>{task.text}</p>
                                                <p className="text-xs text-gray-400">Due: {task.deadline}</p>
                                            </div>
                                            <select value={task.assignedTo || ''} onChange={(e) => assignTask(task.id, e.target.value)} className="text-xs bg-gray-700 text-white p-1 rounded-md focus:ring-1 focus:ring-yellow-400 outline-none border border-gray-600 max-w-[150px]">
                                                <option value="">Unassigned</option>
                                                {activeCase.team.map(name => <option key={name} value={name}>{name}</option>)}
                                            </select>
                                        </div>
                                        ))
                                    ) : (
                                    <p className="text-gray-500 text-sm text-center py-4">No tasks generated. Add a proceeding with a future adjournment date to create tasks.</p>
                                    )}
                                </div>
                             </div>
                             <NewTaskForm onAddTask={addManualTask} team={activeCase.team} />
                              <div className="mt-6">
                                <h3 className="text-lg font-bold text-white mb-2">Send Reminders</h3>
                                <div className="bg-gray-800/60 p-4 rounded-lg">
                                    <p className="text-sm text-gray-400 mb-3">Send an email with all open tasks to the configured team address.</p>
                                    <button onClick={handleSendReminders} disabled={!activeCase?.reminderConfig.email || activeCase?.tasks.filter(t=>!t.completed).length === 0} className="w-full text-sm bg-green-600 text-white px-3 py-2 rounded-lg hover:bg-green-500 disabled:bg-gray-600/50 disabled:cursor-not-allowed flex items-center justify-center space-x-2">
                                        <BellIcon className="w-5 h-5"/><span>Send Task Reminders</span>
                                    </button>
                                </div>
                              </div>
                         </div>
                    )}
                    {activeTab === 'client' && (
                        <div className="space-y-6">
                             <div>
                                <h3 className="text-lg font-bold text-white">Latest Client Update</h3>
                                <div className="bg-gray-800/60 rounded-md p-3 min-h-[150px]">
                                    {activeCase?.clientUpdates && activeCase.clientUpdates.length > 0 ? (
                                        <textarea
                                            value={editableUpdateContent}
                                            onChange={(e) => setEditableUpdateContent(e.target.value)}
                                            rows={8}
                                            className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"
                                        />
                                    ) : (
                                        <div className="flex items-center justify-center h-full">
                                            <p className="text-gray-500">Updates generated after a proceeding is logged will appear here.</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                             <div className="bg-gray-800/60 p-4 rounded-lg">
                                <label className="text-sm font-medium text-gray-300 mb-1 block">Client Email</label>
                                <input type="email" placeholder="client@example.com" value={activeCase?.clientEmail || ''} onChange={e => updateActiveCase({ clientEmail: e.target.value })}
                                    className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm" />
                                <button onClick={handleSendClientUpdate} disabled={!editableUpdateContent || !activeCase?.clientEmail} className="mt-3 w-full text-sm bg-blue-600 text-white px-3 py-2 rounded-lg hover:bg-blue-500 disabled:bg-gray-600/50 disabled:cursor-not-allowed flex items-center justify-center space-x-2">
                                    <EnvelopeIcon className="w-5 h-5"/><span>Send Latest Update to Client</span>
                                </button>
                             </div>
                        </div>
                    )}
                    {activeTab === 'reporting' && (
                        <div className="space-y-6">
                            <div>
                                <h3 className="text-lg font-bold text-white mb-2">Generate Case Report</h3>
                                <div className="bg-gray-800/60 p-4 rounded-lg space-y-3">
                                    <p className="text-sm text-gray-400">Select a date range to generate a comprehensive progress report for this case.</p>
                                    <div className="flex items-center space-x-2">
                                        <input type="date" value={reportStartDate} onChange={e => setReportStartDate(e.target.value)} className="w-1/2 bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                                        <span className="text-gray-400">to</span>
                                        <input type="date" value={reportEndDate} onChange={e => setReportEndDate(e.target.value)} className="w-1/2 bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                                    </div>
                                    <button onClick={handleGenerateReport} disabled={isLoading} className="w-full bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300 transition-colors text-sm disabled:bg-gray-600">
                                        {isLoading ? 'Processing...' : 'Generate Report'}
                                    </button>
                                </div>
                            </div>
                            {generatedReport && (
                                <div>
                                    <h3 className="text-lg font-bold text-white mb-2">Generated Report</h3>
                                    <div className="bg-gray-800/60 rounded-md p-3">
                                        <pre className="text-sm text-gray-300 whitespace-pre-wrap font-sans">{generatedReport}</pre>
                                    </div>
                                    <button onClick={() => downloadReportAsDocx(generatedReport, activeCase?.name || 'report')} className="mt-3 w-full bg-white text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-gray-200 transition-colors text-sm">Download Report (.docx)</button>
                                </div>
                            )}
                        </div>
                    )}
                    {activeTab === 'settings' && activeCase && (
                        <div className="space-y-6">
                            <div>
                                <h3 className="text-lg font-bold text-white">Case Settings</h3>
                                <div>
                                    <label className="text-sm font-medium text-gray-300">Case Name / Number</label>
                                    <input type="text" value={activeCase?.name || ''} onChange={e => updateActiveCase({ name: e.target.value })}
                                        className="w-full mt-1 bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm" />
                                </div>
                                <div className="mt-4">
                                    <label className="text-sm font-medium text-gray-300">Counsel Role</label>
                                    <select value={activeCase?.counselRole || ''} onChange={e => updateActiveCase({ counselRole: e.target.value as CounselRole })}
                                        className="w-full mt-1 bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm">
                                        {COUNSEL_ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                                    </select>
                                </div>
                                <div className="mt-4">
                                    <label className="text-sm font-medium text-gray-300">Team Reminder Email</label>
                                    <input type="email" placeholder="team@legalfirm.com" value={activeCase?.reminderConfig.email || ''} onChange={e => updateActiveCase({ reminderConfig: { ...activeCase?.reminderConfig, email: e.target.value } })}
                                        className="w-full mt-1 bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm" />
                                </div>
                            </div>
                            <TeamManagement team={activeCase.team} onUpdateTeam={(newTeam) => updateActiveCase({ team: newTeam })}/>
                            <div className="pt-4 mt-4 border-t border-red-500/30">
                                <h4 className="text-lg font-bold text-red-400">Danger Zone</h4>
                                <button onClick={() => activeCase && deleteCase(activeCase.id)} className="mt-2 w-full bg-red-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-red-500">Delete This Case</button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
        </>
    );
};


const NewCaseForm: React.FC<{ onAddCase: (name: string, role: CounselRole) => void }> = ({ onAddCase }) => {
    const [caseName, setCaseName] = useState('');
    const [role, setRole] = useState<CounselRole>(COUNSEL_ROLES[0]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (caseName.trim()) {
            onAddCase(caseName.trim(), role);
            setCaseName('');
            setRole(COUNSEL_ROLES[0]);
        }
    };
    return (
        <form onSubmit={handleSubmit} className="space-y-2 p-2">
            <input type="text" value={caseName} onChange={e => setCaseName(e.target.value)}
                placeholder="Enter new case name or number"
                className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700"/>
            <div className="flex items-center space-x-2">
                <select value={role} onChange={e => setRole(e.target.value as CounselRole)}
                    className="flex-grow bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm">
                    {COUNSEL_ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
                <button type="submit" className="p-2 rounded-full bg-yellow-400 text-gray-900 hover:bg-yellow-300 transition-colors">
                    <PlusIcon className="w-6 h-6"/>
                </button>
            </div>
        </form>
    );
};

const ProceedingLogger: React.FC<{ onAddProceeding: (proceeding: Omit<Proceeding, 'id'>) => void; team: string[] }> = ({ onAddProceeding, team }) => {
    const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
    const [summary, setSummary] = useState('');
    const [nextAdjournmentDate, setNextAdjournmentDate] = useState('');
    const [adjournmentPurpose, setAdjournmentPurpose] = useState('');
    const [attendingCounsel, setAttendingCounsel] = useState('');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!summary.trim()) {
            alert("Please enter a summary of the proceeding.");
            return;
        }
        onAddProceeding({
            date,
            summary: summary.trim(),
            nextAdjournmentDate: nextAdjournmentDate || undefined,
            adjournmentPurpose: adjournmentPurpose.trim() || undefined,
            attendingCounsel: attendingCounsel.trim() || undefined,
        });
        setDate(new Date().toISOString().split('T')[0]);
        setSummary('');
        setNextAdjournmentDate('');
        setAdjournmentPurpose('');
        setAttendingCounsel('');
    };

    return (
        <div className="p-4 bg-gray-800/60 rounded-xl">
            <h3 className="text-lg font-bold text-white mb-2">Log New Proceeding</h3>
            <form onSubmit={handleSubmit} className="space-y-3">
                 <div>
                    <label className="text-xs text-gray-400">Date of Proceeding</label>
                    <input type="date" value={date} onChange={e => setDate(e.target.value)} required
                        className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                 </div>
                <textarea value={summary} onChange={e => setSummary(e.target.value)} rows={3}
                    placeholder="Summary of today's proceedings..." required
                    className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                <div className="flex space-x-2">
                    <input type="date" value={nextAdjournmentDate} onChange={e => setNextAdjournmentDate(e.target.value)}
                        className="w-1/2 bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                    <input type="text" value={adjournmentPurpose} onChange={e => setAdjournmentPurpose(e.target.value)}
                        placeholder="Purpose of adjournment"
                        className="w-1/2 bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                </div>
                 <div>
                    <input list="counsel-list" value={attendingCounsel} onChange={e => setAttendingCounsel(e.target.value)}
                        placeholder="Attending Counsel (type new or select)"
                        className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                    <datalist id="counsel-list">
                        {team.map(name => <option key={name} value={name} />)}
                    </datalist>
                </div>
                <button type="submit" className="w-full bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300 transition-colors text-sm">
                    Log Proceeding & Generate Actions
                </button>
            </form>
        </div>
    );
};

const EditProceedingForm: React.FC<{
    proceeding: Proceeding;
    team: string[];
    onSave: (proceeding: Proceeding) => void;
    onCancel: () => void;
}> = ({ proceeding, team, onSave, onCancel }) => {
    const [formData, setFormData] = useState(proceeding);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSave(formData);
    };

    return (
        <div className="p-4 bg-gray-900 rounded-xl border border-yellow-500/50">
            <h4 className="text-md font-bold text-white mb-2">Editing Proceeding</h4>
            <form onSubmit={handleSubmit} className="space-y-3">
                 <div>
                    <label className="text-xs text-gray-400">Date of Proceeding</label>
                    <input type="date" name="date" value={formData.date} onChange={handleChange} required
                        className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                 </div>
                <textarea name="summary" value={formData.summary} onChange={handleChange} rows={3}
                    placeholder="Summary..." required
                    className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                <div className="flex space-x-2">
                    <input type="date" name="nextAdjournmentDate" value={formData.nextAdjournmentDate || ''} onChange={handleChange}
                        className="w-1/2 bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                    <input type="text" name="adjournmentPurpose" value={formData.adjournmentPurpose || ''} onChange={handleChange}
                        placeholder="Purpose of adjournment"
                        className="w-1/2 bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                </div>
                 <div>
                    <input list={`counsel-list-edit-${proceeding.id}`} name="attendingCounsel" value={formData.attendingCounsel || ''} onChange={handleChange}
                        placeholder="Attending Counsel"
                        className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                    <datalist id={`counsel-list-edit-${proceeding.id}`}>
                        {team.map(name => <option key={name} value={name} />)}
                    </datalist>
                </div>
                <div className="flex space-x-2 justify-end">
                    <button type="button" onClick={onCancel} className="bg-gray-600 text-white font-bold py-1 px-3 rounded-lg hover:bg-gray-500 text-xs">Cancel</button>
                    <button type="submit" className="bg-green-600 text-white font-bold py-1 px-3 rounded-lg hover:bg-green-500 text-xs">Save Changes</button>
                </div>
            </form>
        </div>
    )
}

const NewTaskForm: React.FC<{ onAddTask: (task: Omit<Task, 'id' | 'completed'>) => void; team: string[]; }> = ({ onAddTask, team }) => {
    const [text, setText] = useState('');
    const [deadline, setDeadline] = useState('');
    const [assignedTo, setAssignedTo] = useState('');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!text.trim() || !deadline) {
            alert("Please provide both a task description and a deadline.");
            return;
        }
        onAddTask({ text, deadline, assignedTo: assignedTo || undefined });
        setText('');
        setDeadline('');
        setAssignedTo('');
    };

    return (
        <div className="p-4 bg-gray-800/60 rounded-xl">
            <h3 className="text-lg font-bold text-white mb-2">Add Manual Task</h3>
            <form onSubmit={handleSubmit} className="space-y-2">
                <input type="text" value={text} onChange={e => setText(e.target.value)} placeholder="New task description..."
                    className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                 <select value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm">
                    <option value="">Assign to... (Optional)</option>
                    {team.map(name => <option key={name} value={name}>{name}</option>)}
                </select>
                <div className="flex items-center space-x-2">
                    <input type="date" value={deadline} onChange={e => setDeadline(e.target.value)}
                        className="flex-grow bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                    <button type="submit" className="p-2 rounded-full bg-yellow-400 text-gray-900 hover:bg-yellow-300 transition-colors">
                        <PlusIcon className="w-6 h-6"/>
                    </button>
                </div>
            </form>
        </div>
    );
};

const TeamManagement: React.FC<{ team: string[]; onUpdateTeam: (newTeam: string[]) => void; }> = ({ team, onUpdateTeam }) => {
    const [newName, setNewName] = useState('');

    const handleAdd = () => {
        if (newName.trim() && !team.includes(newName.trim())) {
            onUpdateTeam([...team, newName.trim()]);
            setNewName('');
        }
    };

    const handleDelete = (nameToDelete: string) => {
        onUpdateTeam(team.filter(name => name !== nameToDelete));
    };

    return (
        <div>
            <h3 className="text-lg font-bold text-white">Team Management</h3>
            <div className="mt-2 p-2 bg-gray-800/60 rounded-lg max-h-40 overflow-y-auto space-y-1">
                {team.length > 0 ? team.map(name => (
                    <div key={name} className="flex justify-between items-center bg-gray-900 p-2 rounded">
                        <p className="text-sm text-gray-300">{name}</p>
                        <button onClick={() => handleDelete(name)} className="text-red-400 hover:text-red-300"><TrashIcon className="w-4 h-4"/></button>
                    </div>
                )) : <p className="text-xs text-gray-500 text-center">No team members added yet.</p>}
            </div>
            <div className="mt-2 flex space-x-2">
                <input type="text" value={newName} onChange={e => setNewName(e.target.value)} placeholder="Add new counsel name"
                    className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 text-sm"/>
                <button onClick={handleAdd} className="bg-green-600 text-white font-bold px-4 rounded-lg hover:bg-green-500 text-sm">Add</button>
            </div>
        </div>
    );
};