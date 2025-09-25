import React from 'react';
import type { Agent, SubscriptionTier } from '../types';
import { AgentType } from '../types';
import { ChatInterface } from './ChatInterface';
import { DocumentProcessor } from './DocumentProcessor';
import { ComplianceMonitor } from './ComplianceMonitor';
import { CaseManager } from './CaseManager';
import { SocialMediaManager } from './SocialMediaManager';
import { LawTutor } from './LawTutor';

interface AgentViewProps {
  agent: Agent;
  subscriptionTier: SubscriptionTier;
  onAction: () => void;
  currentUser: string; // Non-null because we're logged in
}

const PlaceholderView: React.FC<{ agentName: string }> = ({ agentName }) => (
    <div className="flex flex-col items-center justify-center h-full bg-gray-800/30 rounded-lg p-8 border-2 border-dashed border-gray-700">
        <h3 className="text-2xl font-bold text-white mb-2">{agentName}</h3>
        <p className="text-gray-400">This feature is under development.</p>
    </div>
);


export const AgentView: React.FC<AgentViewProps> = ({ agent, subscriptionTier, onAction, currentUser }) => {
  
  const renderContent = () => {
    switch (agent.type) {
      case AgentType.CHAT:
        if (agent.id === 'law-tutor') {
            return <LawTutor key={agent.id} agent={agent} onAction={onAction} currentUser={currentUser} />;
        }
        return <ChatInterface key={agent.id} agent={agent} onAction={onAction} />;
      case AgentType.DOCUMENT_PROCESSOR:
        return <DocumentProcessor key={agent.id} agent={agent} onAction={onAction} currentUser={currentUser} />;
      case AgentType.MONITOR:
        return <ComplianceMonitor key={agent.id} agent={agent} onAction={onAction} currentUser={currentUser} />;
      case AgentType.CASE_MANAGER:
        return <CaseManager key={agent.id} agent={agent} onAction={onAction} currentUser={currentUser} />;
      case AgentType.CONTENT_GENERATOR:
        return <SocialMediaManager key={agent.id} agent={agent} onAction={onAction} currentUser={currentUser} />;
      default:
        return <div className="text-center text-gray-500">No view available for this agent type.</div>;
    }
  };

  return (
    <div className="h-full flex flex-col">
      <div className="mb-6">
        <h1 className="text-4xl font-bold text-white tracking-tight">{agent.name}</h1>
        <p className="text-gray-400 mt-2 max-w-3xl">{agent.longDescription}</p>
      </div>
      <div className="flex-1 overflow-y-auto">
        {renderContent()}
      </div>
    </div>
  );
};
