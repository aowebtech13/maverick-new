import React from 'react';
import type { Agent, SubscriptionTier, UsageData } from '../types';
import { CloseIcon, LockClosedIcon } from './IconComponents';

interface SidebarProps {
  agents: Agent[];
  selectedAgentId: string;
  onSelectAgent: (id: string) => void;
  isOpen: boolean;
  onClose: () => void;
  subscriptionTier: SubscriptionTier;
  usage: UsageData;
  getUsageCap: (agentId: string, tier: SubscriptionTier) => number;
}

export const Sidebar: React.FC<SidebarProps> = ({ agents, selectedAgentId, onSelectAgent, isOpen, onClose, subscriptionTier, usage, getUsageCap }) => {

  const getUsageText = (agent: Agent) => {
    const cap = getUsageCap(agent.id, subscriptionTier);
    if (cap === Infinity) {
      return "Unlimited";
    }
    const currentUsage = usage[agent.id] ?? 0;
    const remaining = cap - currentUsage;
    return `${remaining < 0 ? 0 : remaining}/${cap} remaining`;
  };

  return (
    <>
      {/* Backdrop for mobile */}
      {isOpen && (
        <div 
          className="fixed inset-0 bg-black/60 z-30 md:hidden"
          onClick={onClose}
          aria-hidden="true"
        ></div>
      )}
      <aside className={`fixed inset-y-0 left-0 w-80 bg-[#112240] border-r border-gray-700/50 flex flex-col z-40
                        transform transition-transform duration-300 ease-in-out
                        ${isOpen ? 'translate-x-0' : '-translate-x-full'}
                        md:relative md:translate-x-0 md:flex-shrink-0`}>
        <div className="h-20 flex items-center justify-between px-4 border-b border-gray-700/50">
          <h1 className="text-2xl font-bold text-white tracking-wider">Mavericks<span className="text-yellow-400">AI</span></h1>
          <button onClick={onClose} className="md:hidden text-gray-400 hover:text-white">
            <CloseIcon className="w-6 h-6" />
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto p-4 space-y-2">
          {agents.map((agent) => {
            const isSelected = agent.id === selectedAgentId;
            const cap = getUsageCap(agent.id, subscriptionTier);
            const currentUsage = usage[agent.id] ?? 0;
            const isLocked = cap !== Infinity && currentUsage >= cap;

            return (
              <button
                key={agent.id}
                onClick={() => onSelectAgent(agent.id)}
                disabled={isLocked}
                title={isLocked ? `Usage limit reached. Upgrade for more.` : agent.name}
                className={`w-full flex items-start text-left p-3 rounded-lg transition-colors duration-200 ${
                  isSelected 
                    ? 'bg-yellow-400/10 text-yellow-400' 
                    : isLocked
                    ? 'text-gray-600 bg-gray-800/20 cursor-not-allowed'
                    : 'text-gray-400 hover:bg-gray-700/50 hover:text-white'
                }`}
              >
                <div className="flex-shrink-0 mr-4 mt-1">
                   <agent.icon className={`w-6 h-6 ${isSelected ? 'text-yellow-400' : isLocked ? 'text-gray-600' : 'text-gray-500'}`} />
                </div>
                <div className="flex-1">
                  <p className={`font-semibold ${isSelected ? 'text-white' : isLocked ? 'text-gray-500' : 'text-gray-200'}`}>{agent.name}</p>
                  <p className={`text-xs ${isLocked ? 'text-gray-600' : ''}`}>{agent.description}</p>
                   <p className={`text-xs mt-1 font-medium ${isSelected ? 'text-yellow-400/80' : isLocked ? 'text-red-500/70' : 'text-gray-500'}`}>
                      {getUsageText(agent)}
                    </p>
                </div>
                {isLocked && (
                  <div className="ml-2 mt-1">
                    <LockClosedIcon className="w-4 h-4 text-gray-500"/>
                  </div>
                )}
              </button>
            );
          })}
        </nav>
      </aside>
    </>
  );
};