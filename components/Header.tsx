import React from 'react';
import type { SubscriptionTier } from '../types';
import { LogoutIcon, MenuIcon } from './IconComponents';

interface HeaderProps {
    subscriptionTier: SubscriptionTier;
    onUpgradeClick: () => void;
    onLogout: () => void;
    onMenuClick: () => void;
    currentUserEmail: string | null;
    firmName?: string | null;
}

export const Header: React.FC<HeaderProps> = ({ subscriptionTier, onUpgradeClick, onLogout, onMenuClick, currentUserEmail, firmName }) => {
  
  const tierDisplayNames: Record<SubscriptionTier, string> = {
    Free: 'Free Plan',
    Pro: 'Pro Plan',
    Max: 'Max Plan',
    Team: 'Team Plan',
  };
  
  const getInitials = (email: string | null): string => {
    if (!email) return '..';
    const parts = email.split('@')[0].split(/[._-]/);
    return parts.map(p => p.charAt(0)).slice(0, 2).join('').toUpperCase();
  }


  return (
    <header className="h-20 flex-shrink-0 flex items-center justify-between px-4 sm:px-8 border-b border-gray-700/50 bg-[#0a192f]">
      <div className="flex items-center space-x-4">
        <button onClick={onMenuClick} className="md:hidden text-gray-400 hover:text-white transition-colors" title="Open menu">
          <MenuIcon className="w-6 h-6" />
        </button>
      </div>
      <div className="flex items-center space-x-2 sm:space-x-6">
         <div className="text-right">
            <p className="font-semibold text-white truncate max-w-[200px]" title={currentUserEmail ?? ''}>{firmName || currentUserEmail}</p>
            <button onClick={onUpgradeClick} className="text-xs text-yellow-400 font-medium hover:underline transition-colors">
              {tierDisplayNames[subscriptionTier]}
            </button>
         </div>
        <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-gray-700 flex items-center justify-center flex-shrink-0">
            <span className="text-base sm:text-lg font-bold text-yellow-400">{getInitials(currentUserEmail)}</span>
        </div>
        <button onClick={onLogout} className="text-gray-400 hover:text-white transition-colors" title="Sign Out">
            <LogoutIcon className="w-6 h-6" />
        </button>
      </div>
    </header>
  );
};