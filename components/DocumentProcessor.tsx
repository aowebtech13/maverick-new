import React, { useState } from 'react';
import type { Agent, Template } from '../types';
import { DocumentArrowUpIcon, DraftWizardIcon } from './IconComponents';
import { GoogleGenAI, Part, Type } from "@google/genai";
import mammoth from 'mammoth';
import saveAs from 'file-saver';
import { Document, Packer, Paragraph, TextRun, AlignmentType, HeadingLevel, Table, TableRow, TableCell, WidthType, PageBreak, IStylesOptions, Indent } from 'docx';
import * as pdfjsLib from 'pdfjs-dist';
import { useLocalStorage } from '../hooks/useLocalStorage';

interface FileContent {
    type: 'text' | 'image';
    data: string;
    mimeType?: string;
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

const ocrPdf = async (file: File): Promise<string> => {
    const reader = new FileReader();
    const arrayBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        reader.onload = (event) => resolve(event.target?.result as ArrayBuffer);
        reader.onerror = reject;
        reader.readAsArrayBuffer(file);
    });

    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    let fullOcrText = '';
    
    // Limit to first 5 pages for performance and cost reasons.
    const numPagesToProcess = Math.min(pdf.numPages, 5); 

    for (let i = 1; i <= numPagesToProcess; i++) {
        const page = await pdf.getPage(i);
        // Using a scale of 2 for better resolution and OCR accuracy
        const viewport = page.getViewport({ scale: 2.0 }); 
        const canvas = document.createElement('canvas');
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        const canvasContext = canvas.getContext('2d');

        if (!canvasContext) {
            console.error(`OCR failed for page ${i}: could not get canvas context.`);
            fullOcrText += `\n\n--- Page ${i} (OCR failed) ---`;
            continue;
        }

        // FIX: The RenderParameters type requires the 'canvas' property to be passed along with 'canvasContext' and 'viewport'.
        await page.render({ canvasContext, viewport, canvas }).promise;

        const imageDataUrl = canvas.toDataURL('image/jpeg', 0.9); // Use JPEG with some compression
        const base64ImageData = imageDataUrl.split(',')[1];

        try {
            const ocrResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: {
                    parts: [
                        { text: "Transcribe all text from this page image, including any handwritten notes. Output only the transcribed text." },
                        { inlineData: { mimeType: 'image/jpeg', data: base64ImageData } }
                    ]
                }
            });
            fullOcrText += `\n\n--- Page ${i} ---\n${ocrResponse.text}`;
        } catch (e) {
            console.error(`OCR failed for page ${i}:`, e);
            fullOcrText += `\n\n--- Page ${i} (OCR failed) ---`;
        }
    }
    
    if (pdf.numPages > 5) {
        fullOcrText += `\n\n[Note: Only the first 5 pages of the PDF were processed for handwritten notes to ensure performance.]`;
    }

    return fullOcrText;
};


// Schema for the structured document output from DraftWizard
const docSchema = {
    type: Type.OBJECT,
    properties: {
        includeCounselFooter: { type: Type.BOOLEAN },
        header: {
            type: Type.OBJECT,
            properties: {
                court: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Each string is a line for the court's name." },
                suitNo: { type: Type.STRING },
                parties: {
                    type: Type.OBJECT,
                    properties: {
                        claimant: { type: Type.STRING },
                        defendant: { type: Type.STRING },
                    },
                    required: ['claimant', 'defendant']
                },
            },
            required: ['court', 'suitNo', 'parties']
        },
        sections: {
            type: Type.ARRAY,
            items: {
                type: Type.OBJECT,
                properties: {
                    title: { type: Type.STRING },
                    includePartiesInHeader: { type: Type.BOOLEAN, description: "This should always be true. The party block is required for all sections." },
                    content: {
                        type: Type.ARRAY,
                        items: {
                            type: Type.OBJECT,
                            properties: {
                                text: { type: Type.STRING },
                                isNumbered: { type: Type.BOOLEAN },
                                numberingLevel: { type: Type.INTEGER, description: '0 for main headings like 1.0, 1 for sub-points like 1.1' },
                                isQuotation: { type: Type.BOOLEAN },
                                alignment: { type: Type.STRING, enum: ['LEFT', 'CENTER', 'RIGHT', 'JUSTIFIED'] },
                                isBold: { type: Type.BOOLEAN },
                            },
                            required: ['text']
                        }
                    },
                    hasDeponentAndCommissioner: { type: Type.BOOLEAN }
                },
                required: ['title', 'content', 'includePartiesInHeader']
            }
        },
        footer: {
            type: Type.OBJECT,
            properties: {
                claimantCounsel: {
                    type: Type.OBJECT,
                    properties: {
                        name: { type: Type.STRING },
                        address: { type: Type.STRING, description: "Full address with newlines as \\n" },
                    },
                    required: ['name', 'address']
                },
                defendantCounsel: {
                    type: Type.OBJECT,
                    properties: {
                        name: { type: Type.STRING },
                        address: { type: Type.STRING, description: "Full address with newlines as \\n" },
                    },
                    required: ['name', 'address']
                },
            },
            required: ['claimantCounsel', 'defendantCounsel']
        }
    },
    required: ['header', 'sections', 'footer', 'includeCounselFooter']
};

const generateAndDownloadDocx = (jsonString: string, agentName: string) => {
    try {
        const docData = JSON.parse(jsonString);

        // Reusable function to create the party table (now with bolding)
        const createPartyTable = () => new Table({
            columnWidths: [4500, 4500],
            width: { size: 9000, type: WidthType.DXA },
            borders: { top: { style: "none" }, bottom: { style: "none" }, left: { style: "none" }, right: { style: "none" }, insideHorizontal: { style: "none" }, insideVertical: { style: "none" } },
            rows: [
                new TableRow({
                    children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: docData.header.parties.claimant.toUpperCase(), bold: true })] })] }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "CLAIMANT/APPLICANT", bold: true })], alignment: AlignmentType.RIGHT })] }),
                    ],
                }),
                new TableRow({
                    children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "AND", bold: true })], alignment: AlignmentType.LEFT })] }),
                        new TableCell({ children: [new Paragraph("")] }),
                    ],
                }),
                new TableRow({
                    children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: docData.header.parties.defendant.toUpperCase(), bold: true })] })] }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "DEFENDANT/RESPONDENT", bold: true })], alignment: AlignmentType.RIGHT })] }),
                    ],
                }),
            ],
        });
        
        const docBody: (Paragraph | Table)[] = [];
        
        docData.sections.forEach((section: any, index: number) => {
            const isWrittenAddress = section.title.toUpperCase().includes('WRITTEN ADDRESS');
            
            // Add page break and full header for each new section
            if (index > 0) {
                 docBody.push(new Paragraph({ children: [new PageBreak()] }));
            }
            
            docData.header.court.forEach((line: string) => {
                docBody.push(new Paragraph({ text: line, alignment: AlignmentType.CENTER, style: "BoldStyle", spacing: { after: 100 } }));
            });
            docBody.push(new Paragraph({ text: `SUIT NO: ${docData.header.suitNo}`, alignment: AlignmentType.RIGHT, style: "BoldStyle" }));
            
            // Conditionally add party details
            if (section.includePartiesInHeader) {
                docBody.push(new Paragraph({ text: "BETWEEN:", alignment: AlignmentType.LEFT, style: "BoldStyle", spacing: { before: 200, after: 200 } }));
                docBody.push(createPartyTable());
            }
            
            docBody.push(new Paragraph({ text: " ".repeat(10), spacing: { after: 400 } }));

            // Section title
            docBody.push(new Paragraph({
                text: section.title,
                heading: HeadingLevel.HEADING_1,
                alignment: AlignmentType.CENTER,
                spacing: { after: 400 }
            }));

            // Section content
            section.content.forEach((p: any) => {
                // Failsafe: Strip leading numbers from AI output if isNumbered is true, to prevent double-numbering.
                const paragraphText = p.isNumbered ? p.text.replace(/^\s*\d+\.\s*/, '') : p.text;

                const paragraphOptions: any = {
                    text: paragraphText,
                    spacing: { line: 360 },
                };

                if (p.isBold) {
                    paragraphOptions.style = "BoldStyle";
                }

                if (p.isQuotation) {
                    paragraphOptions.run = { bold: true, italics: true };
                }

                if (isWrittenAddress) {
                    paragraphOptions.alignment = AlignmentType.JUSTIFIED;
                    // No indent for anything in Written Address
                } else {
                    // Logic for other sections
                    if (p.isQuotation) {
                        paragraphOptions.alignment = AlignmentType.CENTER;
                        paragraphOptions.indent = { left: 720, right: 720 };
                    } else {
                        paragraphOptions.alignment = AlignmentType.JUSTIFIED;
                    }
                }
                
                if (p.isNumbered) {
                     paragraphOptions.numbering = { reference: `section-${index}-numbering`, level: 0 };
                }
                
                if (p.numberingLevel !== undefined) {
                    paragraphOptions.numbering = { reference: 'written-address-numbering', level: p.numberingLevel };
                }

                docBody.push(new Paragraph(paragraphOptions));
            });
            
            // Affidavit blocks
            if (section.hasDeponentAndCommissioner) {
                docBody.push(new Paragraph({ text: "", spacing: { after: 800 } }));
                docBody.push(new Paragraph({ text: "____________________", alignment: AlignmentType.RIGHT }));
                docBody.push(new Paragraph({ text: "DEPONENT", alignment: AlignmentType.RIGHT }));
                docBody.push(new Paragraph({ text: "", spacing: { after: 800 } }));
                docBody.push(new Paragraph({ text: "SWORN TO at the High Court Registry, ", alignment: AlignmentType.LEFT }));
                docBody.push(new Paragraph({ text: "This ______ day of _______________, 20____", alignment: AlignmentType.LEFT }));
                docBody.push(new Paragraph({ text: "", spacing: { after: 400 } }));
                docBody.push(new Paragraph({ text: "__________________________________", alignment: AlignmentType.CENTER }));
                docBody.push(new Paragraph({ text: "BEFORE ME", alignment: AlignmentType.CENTER }));
                docBody.push(new Paragraph({ text: "COMMISSIONER FOR OATHS", alignment: AlignmentType.CENTER }));
            }
        });

        // Conditionally add footer addresses with new layout
        if (docData.includeCounselFooter) {
            docBody.push(new Paragraph({ text: "", spacing: { after: 800 } }));
            
            // Claimant's Counsel to the RIGHT
            docBody.push(new Paragraph({ text: docData.footer.claimantCounsel.name, alignment: AlignmentType.RIGHT, style: "BoldStyle" }));
            docData.footer.claimantCounsel.address.split('\n').forEach((line: string) => {
                docBody.push(new Paragraph({ text: line, alignment: AlignmentType.RIGHT }));
            });

            docBody.push(new Paragraph({ text: "", spacing: { after: 400 } }));

            // Defendant's Counsel ("Address for Service") to the LEFT
            docBody.push(new Paragraph({ text: docData.footer.defendantCounsel.name, alignment: AlignmentType.LEFT, style: "BoldStyle" }));
            docData.footer.defendantCounsel.address.split('\n').forEach((line: string) => {
                docBody.push(new Paragraph({ text: line, alignment: AlignmentType.LEFT }));
            });
        }
        
        // --- Create numbering definitions ---
        const regularNumbering = docData.sections
            .map((_: any, index: number) => ({
                reference: `section-${index}-numbering`,
                levels: [{
                    level: 0,
                    format: "decimal",
                    text: "%1.",
                    alignment: AlignmentType.START,
                    style: { paragraph: { indent: { left: 720, hanging: 360 } } }
                }],
            }));
            
        const writtenAddressNumbering = {
            reference: 'written-address-numbering',
            levels: [
                {
                    level: 0,
                    format: 'decimal',
                    text: '%1.0.',
                    alignment: AlignmentType.START,
                    style: { paragraph: {} },
                },
                {
                    level: 1,
                    format: 'decimal',
                    text: '%1.%2.',
                    alignment: AlignmentType.START,
                    style: { paragraph: {} },
                },
            ],
        };


        const docStyles: IStylesOptions = {
            default: {
                document: { run: { size: 24, font: "Times New Roman" } },
            },
            paragraphStyles: [
                { id: "BoldStyle", name: "Bold Style", run: { bold: true } },
                { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", run: { size: 28, bold: true, underline: {} } }
            ],
        };

        const doc = new Document({
             numbering: { config: [...regularNumbering, writtenAddressNumbering] },
            styles: docStyles,
            sections: [{ children: docBody }],
        });
        
        Packer.toBlob(doc).then(blob => {
            saveAs(blob, `${agentName}-output.docx`);
        });

    } catch (e) {
        console.error("Failed to parse AI response as JSON or generate document", e);
        const blob = new Blob([jsonString], { type: "text/plain;charset=utf-8" });
        saveAs(blob, `${agentName}-output-fallback.txt`);
        alert("Could not generate a formatted document. The AI's response was not valid. A plain text file containing the raw data has been downloaded instead.");
    }
}


interface DocumentProcessorProps {
  agent: Agent;
  onAction: () => void;
  currentUser: string;
}

export const DocumentProcessor: React.FC<DocumentProcessorProps> = ({ agent, onAction, currentUser }) => {
  const [templateFile, setTemplateFile] = useState<File | null>(null);
  const [templateContent, setTemplateContent] = useState<FileContent | null>(null);
  
  const [supportingFile, setSupportingFile] = useState<File | null>(null);
  const [supportingContent, setSupportingContent] = useState<FileContent | null>(null);

  const [instructions, setInstructions] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isOcrProcessing, setIsOcrProcessing] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [templates, setTemplates] = useLocalStorage<Template[]>(currentUser, `${agent.id}-templates`, []);
  const [searchQuery, setSearchQuery] = useState('');

  const isDraftingAgent = agent.id === 'draft-wizard' || agent.id === 'board-assistant';
  const isRevisorAgent = agent.id === 'revisor';
  const isResearcherAgent = agent.id === 'researcher';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, fileType: 'template' | 'supporting') => {
    if (e.target.files && e.target.files.length > 0) {
      const uploadedFile = e.target.files[0];
      try {
        const content = await processFile(uploadedFile);
        let finalContent = content;

        // OCR for Board Assistant's supporting documents
        if (agent.id === 'board-assistant' && fileType === 'supporting' && (uploadedFile.type.startsWith('image/') || uploadedFile.type === 'application/pdf')) {
          setIsOcrProcessing(true);
          
          let ocrText = '';
          if (uploadedFile.type.startsWith('image/') && content.type === 'image') {
            const ocrResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: { parts: [
                    { text: "Transcribe all text from this image, including any handwritten notes. Output only the transcribed text." },
                    { inlineData: { mimeType: content.mimeType!, data: content.data } }
                ]}
            });
            ocrText = ocrResponse.text;
            finalContent = { type: 'text', data: ocrText };
          } else if (uploadedFile.type === 'application/pdf') {
            ocrText = await ocrPdf(uploadedFile);
            const existingText = content.type === 'text' ? content.data : '';
            finalContent = { type: 'text', data: `${existingText}\n\n--- TRANSCRIPTION OF HANDWRITTEN NOTES ---\n${ocrText}` };
          }
          setIsOcrProcessing(false);
        }

        if (fileType === 'template') {
          setTemplateFile(uploadedFile);
          setTemplateContent(finalContent);
        } else {
          setSupportingFile(uploadedFile);
          setSupportingContent(finalContent);
        }
      } catch (error) {
        console.error("Error reading file:", error);
        alert("Could not read the file. Please try a different format.");
        if(fileType === 'template') setTemplateFile(null);
        if(fileType === 'supporting') setSupportingFile(null);
        setIsOcrProcessing(false); // Ensure this is reset
      }
    }
  };

  const saveTemplate = () => {
    if (templateFile && templateContent && templateContent.type === 'text') {
      const newTemplate: Template = {
        id: new Date().toISOString(),
        name: templateFile.name,
        content: templateContent.data,
        createdAt: new Date().toLocaleDateString(),
      };
      setTemplates(prev => [newTemplate, ...prev]);
      alert(`Template "${templateFile.name}" saved to knowledge base.`);
    }
  };
  
  const useTemplate = (template: Template) => {
    setTemplateFile(null); // Clear file upload state
    setTemplateContent({type: 'text', data: template.content});
    alert(`Using template: ${template.name}`);
  };

  const deleteTemplate = (id: string) => {
    if(window.confirm("Are you sure you want to delete this template?")){
      setTemplates(prev => prev.filter(t => t.id !== id));
    }
  };

  const handleProcess = async () => {
    const hasRequiredFiles = isRevisorAgent ? supportingContent : (templateContent || instructions);
    if (!hasRequiredFiles) {
      alert("Please provide the required documents or instructions.");
      return;
    }

    onAction();
    setIsProcessing(true);
    setResult(null);
    
    let contextualTemplateData = templateContent?.type === 'text' ? templateContent.data : null;
    let contextualSupportingData = supportingContent?.type === 'text' ? supportingContent.data : null;

    try {
        const COMPRESSION_TRIGGER_SIZE = 400000; // Compress any single document larger than this many chars

        if (contextualTemplateData && contextualTemplateData.length > COMPRESSION_TRIGGER_SIZE) {
            const compressionPrompt = `You are an AI assistant. A user wants to perform a task using a large document as a TEMPLATE for style and format. Please summarize the key structural elements and extract the most important sections from this template. The goal is to reduce the text size while preserving the template's essence for the user's task: "${instructions}".\n\n---TEMPLATE TO PROCESS---\n${contextualTemplateData}`;
            const compressionResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: compressionPrompt,
            });
            contextualTemplateData = compressionResponse.text;
        }

        if (contextualSupportingData && contextualSupportingData.length > COMPRESSION_TRIGGER_SIZE) {
             const compressionPrompt = `You are an AI assistant. A user wants to perform a task using a large SUPPORTING document for content. Please extract and summarize all information from this document that is relevant to the user's instructions: "${instructions}".\n\n---DOCUMENT TO PROCESS---\n${contextualSupportingData}`;
            const compressionResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: compressionPrompt,
            });
            contextualSupportingData = compressionResponse.text;
        }

        const parts: Part[] = [];
        let initialPrompt = ``;
        let response;
        
        if (isDraftingAgent && agent.id === 'draft-wizard') {
             initialPrompt = `You are ${agent.name}, an expert AI agent specializing in drafting Nigerian court documents. Your output must be a single, valid JSON object that strictly adheres to the provided schema. Do not output any text, explanation, or markdown outside of this JSON object.

**CRITICAL INSTRUCTIONS (MUST BE FOLLOWED EXACTLY):**

1.  **Structure & Formatting:**
    *   **Analyze Template:** Use the user's template as the primary guide for layout, formatting, and the order of sections.
    *   **JSON Schema Adherence:** Your entire output MUST be a valid JSON object matching the schema.
    *   **Justification:** All main body paragraphs in 'content' arrays MUST have their alignment property set to 'JUSTIFIED' unless it is a quotation.
    *   **Bolding:** The court heading, suit number, and the entire parties section (BETWEEN, AND, party names/roles) must be bold. This is handled by the generation code.

2.  **Numbering Rules (VERY IMPORTANT):**
    *   **Standard Numbering (Motions, Affidavits, etc.):** For ALL sections **EXCEPT** the 'Written Address', use the simple numbering style (1., 2., 3.). To do this, set the \`isNumbered\` property to \`true\` and **DO NOT** set the \`numberingLevel\` property. The 'text' property MUST contain ONLY the paragraph's content, without any leading number.
    *   **Written Address Numbering:** For the 'Written Address' section **ONLY**, you MUST use the hierarchical style (1.0, 1.1, 2.0, etc.). To do this, set the \`numberingLevel\` property (0 for main headings like '1.0 INTRODUCTION', 1 for sub-points like '1.1') and **DO NOT** set the \`isNumbered\` property.
    *   **Quotations:** When quoting a legal text or authority in a Written Address, you MUST set the content item's \`isQuotation\` property to \`true\`. The text will be automatically centered, bolded, italicized, and indented.

3.  **Content & Phrasing (Legal Conventions):**
    *   **Party Names:** All party names in the 'parties' object of the JSON header MUST be in ALL CAPS.
    *   **Case Citations:** For 'Written Address' or 'Brief of Arguments', all legal case citations must be in full format and ALL CAPS.
    *   **Pleading Documents (Statement of Claim/Defense):** When referencing a document, use the exact phrasing: "...is hereby pleaded and will be relied upon at the trial of this suit."
    *   **Evidentiary Documents (Affidavit/Witness Statement):** When referencing a document, use the exact phrasing: "...is hereby attached and marked as Exhibit A". Manage the exhibit marking sequentially (Exhibit A, B, C, etc.).

4.  **Conditional Headers & Footers:**
    *   **Parties in Header:** For ALL sections, you MUST set \`includePartiesInHeader\` to \`true\`.
    *   **Counsel Address Footer:** Set the root-level \`includeCounselFooter\` to \`true\` for primary pleadings (e.g., Statement of Claim) and \`false\` for evidentiary documents (e.g., Affidavit, Witness Statement).
    *   **Deponent/Commissioner Block:** For Affidavits/Witness Statements, set \`hasDeponentAndCommissioner\` to \`true\` ONLY on the very last section of that document to prevent duplication.

5.  **Handling Motions:**
    *   **Composite Document:** For ANY Motion, the \`sections\` array must contain three objects in this order: 1. The Motion, 2. The "AFFIDAVIT IN SUPPORT", and 3. The "WRITTEN ADDRESS IN SUPPORT".
    *   **Motion Heading Content:** You MUST use your legal knowledge and research capabilities to find and insert the specific, correct Order, Rule, Section, or Law into the motion's title (e.g., "...BROUGHT PURSUANT TO ORDER 23 RULE 1..."). This must be accurate for the jurisdiction.
    *   **Motion Section Content:** The first section (the Motion) is a single, continuous document. Its \`content\` array must include the title, reliefs, grounds, date, and counsel's name/address.
    *   **No Global Footer for Motions:** For any Motion, you MUST set \`includeCounselFooter\` to \`false\`.

Now, generate the complete JSON object based on the user's instructions and provided files.`;
            
            parts.push({text: initialPrompt});
            if (contextualTemplateData) parts.push({text: `\n\n---TEMPLATE FOR STYLE REFERENCE---\n${contextualTemplateData}\n---END TEMPLATE---`});
            if (contextualSupportingData) parts.push({text: `\n\n---SUPPORTING DOCUMENT FOR CONTENT---\n${contextualSupportingData}\n---END SUPPORTING DOCUMENT---`});
            if (instructions) parts.push({text: `\n\n---USER INSTRUCTIONS---\n${instructions}\n---END INSTRUCTIONS---`});

            response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: { parts },
                config: {
                    responseMimeType: "application/json",
                    responseSchema: docSchema,
                }
            });

        } else {
             initialPrompt = `You are ${agent.name}, a specialized AI agent within the MavericksAI platform. IMPORTANT: Your output must be a complete, final document or report, formatted as professional plain text only. Do not use emojis. Do not use any markdown (e.g., '*', '_', '#'). The entire output should consist of the document content itself, with clear paragraphs and spacing for professional structure.`;

            if (agent.id === 'board-assistant') {
                initialPrompt += ` Your task is to generate a professional document. IMPORTANT: You must use the provided template *only* for its style, format, structure, and tone. DO NOT reproduce content directly from the template. The substance of the new document must be created based on the user's instructions and the content of the supporting document.`;
            } else if (isRevisorAgent) {
                const currentDate = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
                const documentName = supportingFile ? supportingFile.name : "User-Provided Document";

                initialPrompt = `You are a top-tier legal and compliance consultant from a world-leading consulting firm. Your analysis and reports are the gold standard for professionalism, clarity, and structure. Your output MUST be a complete, professionally formatted plain text report.

CRITICAL FORMATTING INSTRUCTIONS (MUST BE FOLLOWED EXACTLY):

1.  **NO MARKDOWN OR SYMBOLS:** Do not use any markdown symbols like asterisks (*), hashtags (#), or underscores (_). The entire output must be clean text.
2.  **DATE OF REVIEW:** The date for this report is ${currentDate}.
3.  **HEADINGS:**
    *   **Main Headings:** Use ALL CAPS for main section titles (e.g., EXECUTIVE SUMMARY, DETAILED ANALYSIS, RECOMMENDATIONS). Separate main sections with two blank lines for clear visual separation.
    *   **Sub-headings:** Use Title Case followed by a colon for sub-headings (e.g., Key Strengths:, Compliance Gaps Identified:).
4.  **SPACING AND PARAGRAPHING:** Use single blank lines between paragraphs to ensure the report is organized and easy to read.
5.  **SUGGESTED REDRAFTS:** When you suggest a new or redrafted clause, you MUST introduce it with the sub-heading "Suggested Redraft:" and then present the redrafted clause indented by 4 spaces on each line to set it apart visually.
6.  **CASE CITATIONS:** All legal case citations MUST be provided in their full format and in ALL CAPS. (e.g., MARWA & ANOR V. NYUAKO & ORS (1980) LPELR-1840(SC)).
7.  **STRUCTURE:** The report must be properly structured. A good structure would be:
    *   Header (CONFIDENTIAL COMPLIANCE REVIEW, Prepared For, Date of Review, Document Under Review)
    *   EXECUTIVE SUMMARY
    *   DETAILED ANALYSIS (with sub-sections for strengths, weaknesses, compliance gaps, etc.)
    *   RECOMMENDATIONS
    *   CONCLUSION

Your task is to conduct a comprehensive analysis of the provided document based on the user's instructions and generate a report following these strict formatting rules.
Document Under Review: ${documentName}
`;
            }
             parts.push({text: initialPrompt});
             if (contextualTemplateData) parts.push({text: `\n\n---TEMPLATE FOR STYLE REFERENCE---\n${contextualTemplateData}`});
             if (contextualSupportingData) parts.push({text: `\n\n---DOCUMENT FOR CONTENT/REVISION---\n${contextualSupportingData}`});
             if (instructions) parts.push({text: `\n\n---USER INSTRUCTIONS---\n${instructions}`});
             
             response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: { parts },
            });
        }
        
        setResult(response.text);

    } catch (error) {
      console.error("Error calling Gemini API:", error);
      setResult("Sorry, an error occurred while generating the document. The uploaded file may be too large or the request could not be processed. Please try again.");
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadDocument = () => {
      if(result) {
        if (isDraftingAgent && agent.id === 'draft-wizard') {
            generateAndDownloadDocx(result, agent.name);
        } else {
            const paragraphs = result.split('\n').map(text => new Paragraph({
                children: [new TextRun(text)],
            }));
            const doc = new Document({
                sections: [{ children: paragraphs }],
            });

            Packer.toBlob(doc).then(blob => {
                saveAs(blob, `${agent.name}-output.docx`);
            });
        }
      }
  }

  const filteredTemplates = templates.filter(t => t.name.toLowerCase().includes(searchQuery.toLowerCase()));
  
  const getPlaceholderText = () => {
    if (isResearcherAgent) return "Conduct a comprehensive research on jurisdiction in Nigeria";
    if (isRevisorAgent) return "e.g., 'Check for compliance with the Companies and Allied Matters Act 2020...'";
    return "e.g., 'Draft a motion for summary judgment based on the attached complaint...'";
  }


  const fileUploadSection = (title: string, file: File | null, content: FileContent | null, onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void, fileType: 'template' | 'supporting', showSaveButton: boolean = false, isOcrProcessing: boolean = false) => (
     <div>
        <label className="block text-lg font-semibold text-white mb-2">{title}</label>
        <div className="mt-2 flex justify-center rounded-lg border-2 border-dashed border-gray-600 px-6 py-10 hover:border-yellow-400 transition-colors">
            <div className="text-center">
                <DocumentArrowUpIcon className="mx-auto h-12 w-12 text-gray-400" />
                <div className="mt-4 flex text-sm leading-6 text-gray-400">
                <label
                    htmlFor={`${fileType}-upload`}
                    className={`relative rounded-md font-semibold focus-within:outline-none focus-within:ring-2 focus-within:ring-yellow-500 focus-within:ring-offset-2 focus-within:ring-offset-gray-900 ${
                        isOcrProcessing ? 'cursor-wait text-gray-500' : 'cursor-pointer text-yellow-400 hover:text-yellow-300'
                    }`}
                >
                    <span>Upload a file</span>
                    <input id={`${fileType}-upload`} name={`${fileType}-upload`} type="file" className="sr-only" onChange={onFileChange} accept=".doc,.docx,.txt,.pdf,image/*" disabled={isOcrProcessing}/>
                </label>
                <p className="pl-1">or drag and drop</p>
                </div>
                <p className="text-xs leading-5 text-gray-500">DOCX, PDF, TXT, PNG, JPG up to 10MB</p>
                {file && !isOcrProcessing && <p className="text-sm text-green-400 mt-4">Selected: {file.name}</p>}
                {isOcrProcessing && (
                    <div className="text-sm text-yellow-400 mt-4 flex items-center justify-center">
                        <svg className="animate-spin -ml-1 mr-3 h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg>
                        <span>Analyzing for handwritten notes...</span>
                    </div>
                )}
                {content && !file && fileType === 'template' && <p className="text-sm text-green-400 mt-4">Using template from knowledge base.</p>}
            </div>
        </div>
        {showSaveButton && file && content && (
            <button 
                onClick={saveTemplate} 
                disabled={content.type !== 'text'}
                className="w-full mt-4 bg-gray-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-gray-500 transition-colors duration-200 disabled:bg-gray-800 disabled:text-gray-500 disabled:cursor-not-allowed"
                title={content.type !== 'text' ? 'Cannot save non-text files as templates' : 'Save Template to Knowledge Base'}
            >
                Save Template to Knowledge Base
            </button>
        )}
    </div>
  )

  return (
    <div className="space-y-8">
        <div className="p-8 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <div className="space-y-6">
                    
                    {isDraftingAgent && fileUploadSection('1. Upload or Select Template', templateFile, templateContent, (e) => handleFileChange(e, 'template'), 'template', true)}
                    
                    {isDraftingAgent && fileUploadSection('2. Upload Supporting Document (for content)', supportingFile, supportingContent, (e) => handleFileChange(e, 'supporting'), 'supporting', false, isOcrProcessing)}

                    {isRevisorAgent && fileUploadSection('1. Upload Document to Revise', supportingFile, supportingContent, (e) => handleFileChange(e, 'supporting'), 'supporting')}

                    <div>
                        <label htmlFor="instructions" className="block text-lg font-semibold text-white mb-2">{isDraftingAgent || isRevisorAgent ? '3.' : '1.'} Provide Instructions</label>
                        <textarea
                            id="instructions"
                            rows={isDraftingAgent ? 5 : 8}
                            value={instructions}
                            onChange={(e) => setInstructions(e.target.value)}
                            className="w-full bg-gray-800 text-white p-4 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700"
                            placeholder={getPlaceholderText()}
                        />
                    </div>
                    <button
                        onClick={handleProcess}
                        disabled={isProcessing}
                        className="w-full bg-yellow-400 text-gray-900 font-bold py-3 px-4 rounded-lg hover:bg-yellow-300 transition-colors duration-200 disabled:bg-gray-600 disabled:cursor-not-allowed flex items-center justify-center space-x-2"
                    >
                        {isProcessing && (
                        <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg>
                        )}
                        <span>{isProcessing ? 'Processing...' : (isRevisorAgent ? 'Generate Analysis' : 'Generate Document')}</span>
                    </button>
                </div>

                <div className="flex flex-col">
                    <label className="block text-lg font-semibold text-white mb-2">{isDraftingAgent || isRevisorAgent ? '4.' : '2.'} Result</label>
                    <div className="flex-1 bg-gray-800 rounded-lg border border-gray-700 flex flex-col items-center justify-center p-6 text-center">
                        {isProcessing && <p className="text-gray-400">Generating your document, please wait...</p>}
                        {!isProcessing && result && (
                        <div className="space-y-4 w-full h-full flex flex-col">
                            <div className="text-left p-4 bg-gray-900 rounded-md overflow-y-auto flex-1 h-0">
                                <pre className="text-sm text-gray-300 whitespace-pre-wrap font-sans">{result}</pre>
                            </div>
                            <button onClick={downloadDocument} className="bg-white text-gray-900 font-bold py-2 px-6 rounded-lg hover:bg-gray-200 transition-colors">
                                Download .docx
                            </button>
                        </div>
                        )}
                        {!isProcessing && !result && <p className="text-gray-500">Your generated document will appear here.</p>}
                    </div>
                </div>
            </div>
        </div>

       {isDraftingAgent && (
        <div className="p-8 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
            <h3 className="text-xl font-bold text-white mb-4">Template Knowledge Base</h3>
            <input 
                type="text"
                placeholder="Search templates..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 mb-4"
            />
            <div className="max-h-60 overflow-y-auto space-y-2 pr-2">
                {filteredTemplates.length > 0 ? filteredTemplates.map(template => (
                    <div key={template.id} className="bg-gray-800 p-3 rounded-lg flex items-center justify-between">
                        <div className="flex items-center space-x-3 overflow-hidden">
                            <DraftWizardIcon className="h-6 w-6 text-yellow-400 flex-shrink-0" />
                            <div className="overflow-hidden">
                                <p className="font-semibold text-white truncate" title={template.name}>{template.name}</p>
                                <p className="text-xs text-gray-400">Saved: {template.createdAt}</p>
                            </div>
                        </div>
                        <div className="space-x-2 flex-shrink-0">
                            <button onClick={() => useTemplate(template)} className="text-sm bg-yellow-400 text-gray-900 px-3 py-1 rounded hover:bg-yellow-300">Use</button>
                            <button onClick={() => deleteTemplate(template.id)} className="text-sm bg-red-600 text-white px-3 py-1 rounded hover:bg-red-500">Delete</button>
                        </div>
                    </div>
                )) : <p className="text-gray-500 text-center py-4">No templates found. Upload a document to save it.</p>}
            </div>
        </div>
       )}
    </div>
  );
};