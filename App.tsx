import React, { useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { AgentView } from './components/AgentView';
import { AGENTS } from './constants';
import type { Agent, SubscriptionTier } from './types';
import { AuthPage } from './components/AuthPage';
import { UpgradeModal } from './components/UpgradeModal';
import { useUsage } from './hooks/useUsage';
import * as pdfjsLib from 'pdfjs-dist';

// Set worker source for pdf.js once for the entire application
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs`;

interface CurrentUser {
  email: string;
  firmName?: string;
}

const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(() => {
    try {
      // Check local storage first for "Remember me" functionality
      let userJson = window.localStorage.getItem('mavericks-currentUser');
      if (userJson) {
        return JSON.parse(userJson);
      }
      // Then check session storage for session-only login
      userJson = window.sessionStorage.getItem('mavericks-currentUser');
      return userJson ? JSON.parse(userJson) : null;
    } catch {
      return null;
    }
  });
  const [selectedAgentId, setSelectedAgentId] = useState<string>(AGENTS[0].id);
  const [subscriptionTier, setSubscriptionTier] = useState<SubscriptionTier>('Free');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  
  const { usage, getRemainingUses, getUsageCap, incrementUsage } = useUsage(currentUser ? currentUser.email : null);

  const isAuthenticated = !!currentUser;
  const selectedAgent = AGENTS.find(agent => agent.id === selectedAgentId) || AGENTS[0];
  
  const handleLogin = (user: { email: string; firmName?: string; }, rememberMe: boolean) => {
    try {
      const storage = rememberMe ? window.localStorage : window.sessionStorage;
      storage.setItem('mavericks-currentUser', JSON.stringify(user));
      setCurrentUser(user);
    } catch (error) {
      console.error("Could not save user to storage", error);
      // Still set in state for the current session even if storage fails
      setCurrentUser(user);
    }
  };

  const handleLogout = () => {
    if (window.confirm("Are you sure you want to sign out? Your session will be cleared.")) {
      try {
        window.sessionStorage.removeItem('mavericks-currentUser');
        window.localStorage.removeItem('mavericks-currentUser');
      } catch (error) {
        console.error("Could not remove user from storage", error);
      }
      setCurrentUser(null);
      setSubscriptionTier('Free'); // Reset tier on logout
    }
  };

  const handleSelectAgent = (id: string) => {
    const agentToSelect = AGENTS.find(agent => agent.id === id);
    if (!agentToSelect) return;

    const remainingUses = getRemainingUses(id, subscriptionTier);
    
    if (remainingUses <= 0) {
      setIsUpgradeModalOpen(true);
    } else {
      setSelectedAgentId(id);
      setIsSidebarOpen(false); // Close sidebar on agent selection
    }
  };
  
  const handleAgentAction = (agentId: string) => {
    // Only increment usage for tiers that have caps
    if (subscriptionTier === 'Free' || subscriptionTier === 'Pro') {
      const remaining = getRemainingUses(agentId, subscriptionTier);
      if (remaining > 0) {
        incrementUsage(agentId);
      }
    }
  }

  const handleUpgrade = (tier: SubscriptionTier) => {
    setSubscriptionTier(tier);
    setIsUpgradeModalOpen(false);
  };

  if (!isAuthenticated || !currentUser) {
    return <AuthPage onLogin={handleLogin} />;
  }

  return (
    <>
      <div className="relative h-screen bg-[#0a192f] text-gray-200 font-sans md:flex">
        <Sidebar 
          agents={AGENTS}
          selectedAgentId={selectedAgentId}
          onSelectAgent={handleSelectAgent}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
          subscriptionTier={subscriptionTier}
          usage={usage}
          getUsageCap={getUsageCap}
        />
        <div className="flex-1 flex flex-col overflow-hidden">
          <Header 
            subscriptionTier={subscriptionTier}
            onUpgradeClick={() => setIsUpgradeModalOpen(true)}
            onLogout={handleLogout} 
            onMenuClick={() => setIsSidebarOpen(true)}
            currentUserEmail={currentUser.email}
            firmName={currentUser.firmName}
          />
          <main className="flex-1 overflow-y-auto p-4 md:p-8">
            <AgentView 
              key={currentUser.email} // Force re-render on user change to reset state
              agent={selectedAgent} 
              subscriptionTier={subscriptionTier}
              onAction={() => handleAgentAction(selectedAgent.id)}
              currentUser={currentUser.email}
            />
          </main>
        </div>
      </div>
      <UpgradeModal
        isOpen={isUpgradeModalOpen}
        onClose={() => setIsUpgradeModalOpen(false)}
        onUpgrade={handleUpgrade}
        currentTier={subscriptionTier}
      />
    </>
  );
};

export default App;