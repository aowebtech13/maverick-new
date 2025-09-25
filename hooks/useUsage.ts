import { useState, useEffect, useCallback } from 'react';
import type { UsageState, Agent, SubscriptionTier } from '../types';
import { AGENTS } from '../constants';

const getInitialStateForUser = (userKey: string): UsageState => {
    try {
        const item = window.localStorage.getItem(userKey);
        if (item) {
            const state: UsageState = JSON.parse(item);
            const resetDate = new Date(state.resetDate);
            const now = new Date();
            // Reset if the current month/year is past the stored reset date
            if (now.getFullYear() > resetDate.getFullYear() || now.getMonth() > resetDate.getMonth()) {
                 const nextResetDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
                 return { usage: {}, resetDate: nextResetDate.toISOString() };
            }
            return state;
        }
    } catch (error) {
        console.error("Error reading usage from localStorage", error);
    }
    // Default initial state for a user
    const now = new Date();
    const nextResetDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return { usage: {}, resetDate: nextResetDate.toISOString() };
};

export const useUsage = (currentUser: string | null) => {
    const [usageState, setUsageState] = useState<UsageState>({ usage: {}, resetDate: '' });
    const userKey = currentUser ? `${currentUser}-mavericksai-usage` : null;

    useEffect(() => {
        if (userKey) {
            setUsageState(getInitialStateForUser(userKey));
        } else {
            // Logged out, reset to a clean state
            const now = new Date();
            const nextResetDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
            setUsageState({ usage: {}, resetDate: nextResetDate.toISOString() });
        }
    }, [userKey]);

    useEffect(() => {
        if (userKey && usageState.resetDate) { // Only save if state is initialized
            try {
                window.localStorage.setItem(userKey, JSON.stringify(usageState));
            } catch (error) {
                console.error("Error saving usage to localStorage", error);
            }
        }
    }, [usageState, userKey]);

    const getAgentById = (agentId: string): Agent | undefined => {
        return AGENTS.find(a => a.id === agentId);
    }

    const getUsageCap = useCallback((agentId: string, tier: SubscriptionTier): number => {
        if (tier === 'Max' || tier === 'Team') {
            return Infinity;
        }
        const agent = getAgentById(agentId);
        return agent?.usageCaps?.[tier] ?? 0;
    }, []);
    
    const getRemainingUses = useCallback((agentId: string, tier: SubscriptionTier): number => {
        const cap = getUsageCap(agentId, tier);
        if (cap === Infinity) return Infinity;
        
        const currentUsage = usageState.usage[agentId] ?? 0;
        return cap - currentUsage;

    }, [usageState.usage, getUsageCap]);

    const incrementUsage = useCallback((agentId: string) => {
        setUsageState(prevState => {
            const currentUsage = prevState.usage[agentId] ?? 0;
            const newUsage = {
                ...prevState.usage,
                [agentId]: currentUsage + 1
            };
            return { ...prevState, usage: newUsage };
        });
    }, []);
    
    // This function is no longer called from App.tsx, as the hook handles resets internally on user change.
    // Kept for potential manual reset functionality in the future.
    const resetUsage = useCallback(() => {
        if (userKey) {
            const now = new Date();
            const nextResetDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
            const newState: UsageState = { usage: {}, resetDate: nextResetDate.toISOString() };
            setUsageState(newState);
        }
    }, [userKey]);

    return {
        usage: usageState.usage,
        getRemainingUses,
        getUsageCap,
        incrementUsage,
        resetUsage
    };
};
