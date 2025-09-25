import { useState, useEffect } from 'react';

export function useLocalStorage<T>(
    userKey: string | null, 
    storageKey: string, 
    initialValue: T
): [T, React.Dispatch<React.SetStateAction<T>>] {
    
    // Creates a unique key for localStorage based on the user and the specific data being stored.
    const getCombinedKey = (): string | null => {
        return userKey ? `${userKey}-${storageKey}` : null;
    }

    const [storedValue, setStoredValue] = useState<T>(() => {
        const combinedKey = getCombinedKey();
        if (typeof window === 'undefined' || !combinedKey) {
            return initialValue;
        }
        try {
            const item = window.localStorage.getItem(combinedKey);
            return item ? JSON.parse(item) : initialValue;
        } catch (error) {
            console.error(`Error reading from localStorage key "${combinedKey}":`, error);
            return initialValue;
        }
    });
    
    // This effect runs when the user logs in or out (userKey changes).
    // It ensures that the state is updated with the correct user's data from localStorage.
    useEffect(() => {
        const combinedKey = getCombinedKey();
        if (!combinedKey) {
            // If user logs out, reset state to the initial value.
            setStoredValue(initialValue);
            return;
        }

        try {
            const item = window.localStorage.getItem(combinedKey);
            setStoredValue(item ? JSON.parse(item) : initialValue);
        } catch (error) {
            console.error(`Error reading from localStorage key "${combinedKey}":`, error);
            setStoredValue(initialValue);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userKey, storageKey]);


    const setValue: React.Dispatch<React.SetStateAction<T>> = (value) => {
        const combinedKey = getCombinedKey();
        if (!combinedKey) {
            console.warn("Attempted to save to localStorage without a logged-in user.");
            return; // Don't save if there's no user.
        }
        try {
            // Allow value to be a function so we have same API as useState
            const valueToStore = value instanceof Function ? value(storedValue) : value;
            setStoredValue(valueToStore);
            window.localStorage.setItem(combinedKey, JSON.stringify(valueToStore));
        } catch (error) {
            console.error(`Error saving to localStorage key "${combinedKey}":`, error);
        }
    };

    return [storedValue, setValue];
}
