import type { SVGProps } from 'react';

export enum AgentType {
  CHAT = 'CHAT',
  DOCUMENT_PROCESSOR = 'DOCUMENT_PROCESSOR',
  MONITOR = 'MONITOR',
  CASE_MANAGER = 'CASE_MANAGER',
  CONTENT_GENERATOR = 'CONTENT_GENERATOR',
}

export type SubscriptionTier = 'Free' | 'Pro' | 'Max' | 'Team';

export interface Agent {
  id: string;
  name: string;
  description: string;
  longDescription: string;
  icon: React.ComponentType<{ className?: string }>;
  type: AgentType;
  usageCaps: {
    [key in SubscriptionTier]?: number;
  };
}

export interface ChatMessage {
  id: number;
  sender: 'user' | 'ai';
  text: string;
  sources?: GroundingChunk[];
}

export interface Template {
  id: string;
  name:string;
  content: string; // Will store text content extracted from file
  createdAt: string;
}

export interface KnowledgeBaseFile {
  name: string;
  content: string;
}

// FIX: Add missing UserCredentials interface to resolve import error in AuthPage.tsx.
export interface UserCredentials {
  email: string;
  password: string;
  firmName?: string;
}

export type UserRole = 'admin' | 'user';

// --- Usage Tracking Types ---
export type UsageData = {
    [agentId: string]: number;
};

export interface UsageState {
    usage: UsageData;
    resetDate: string;
}

// --- Compliance Monitor Types ---
export interface MonitoringConfig {
  industries: string[];
  jurisdiction: string;
  frequency: 'Daily' | 'Weekly' | 'Monthly';
  email: string;
}

export interface GroundingChunk {
  // FIX: made web property optional to match @google/genai type
  web?: {
    uri?: string;
    title?: string;
  };
}

export interface ComplianceReport {
  id: string;
  date: string;
  content: string;
  sources: GroundingChunk[];
}


// --- Case Manager Types ---
export type CounselRole = "Claimant's Counsel" | "Defendant's Counsel" | "Watching Brief";

export interface Proceeding {
  id: string;
  date: string;
  summary: string;
  nextAdjournmentDate?: string;
  adjournmentPurpose?: string;
  attendingCounsel?: string;
}

export interface Task {
  id: string;
  text: string;
  deadline: string;
  completed: boolean;
  assignedTo?: string;
}

export interface ClientUpdate {
  id: string;
  date: string;
  content: string;
}

export interface Case {
  id: string;
  name: string;
  counselRole: CounselRole;
  clientEmail: string;
  proceedings: Proceeding[];
  tasks: Task[];
  clientUpdates: ClientUpdate[];
  reminderConfig: {
    email: string;
    slack: string;
  };
  team: string[];
}

// --- Social Media Manager Types ---
export interface SocialPostBrief {
  topic: string;
  jurisdiction: string;
  contentType: string;
  tone: string;
  context: string;
}

export interface SocialPostDraft {
  text: string;
  hashtags: string;
}

export type SocialPostStatus =
  | 'brief'
  | 'drafting'
  | 'review'
  | 'generating_image_prompt'
  | 'generating_image'
  | 'completed'
  | 'failed';

export interface SocialPost {
  id: string;
  status: SocialPostStatus;
  brief: SocialPostBrief;
  drafts: SocialPostDraft[];
  selectedDraftIndex: number | null;
  finalText: string | null;
  imagePrompt: string | null;
  imageUrl: string | null; // base64 string
  sources: GroundingChunk[];
  error?: string;
  createdAt: string;
}