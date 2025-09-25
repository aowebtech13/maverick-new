import React, { useState } from 'react';
import type { UserCredentials } from '../types';
import { PolicyModal } from './PolicyModal';

interface AuthPageProps {
  onLogin: (user: { email: string; firmName?: string }, rememberMe: boolean) => void;
}

const USER_DB_KEY = 'mavericksai-users';
type AuthView = 'signIn' | 'signUp' | 'forgotPassword';
type ForgotPasswordStep = 'enterEmail' | 'resetPassword';

export const AuthPage: React.FC<AuthPageProps> = ({ onLogin }) => {
  const [view, setView] = useState<AuthView>('signIn');
  
  // Form fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [firmName, setFirmName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  // "Remember me" state
  const [rememberMe, setRememberMe] = useState(false);

  // Forgot password flow state
  const [forgotPasswordStep, setForgotPasswordStep] = useState<ForgotPasswordStep>('enterEmail');
  const [emailToReset, setEmailToReset] = useState<string>('');

  // Consent modal state
  const [showConsent, setShowConsent] = useState(() => {
    try {
      return !window.localStorage.getItem('mavericks-consent');
    } catch {
      return true;
    }
  });
  const [showPolicy, setShowPolicy] = useState(false);

  // Helper to get users from localStorage
  const getUsers = (): UserCredentials[] => {
    try {
      const users = window.localStorage.getItem(USER_DB_KEY);
      return users ? JSON.parse(users) : [];
    } catch (e) {
      console.error("Failed to read user database:", e);
      return [];
    }
  };

  // Helper to save users to localStorage
  const saveUsers = (users: UserCredentials[]) => {
    try {
      window.localStorage.setItem(USER_DB_KEY, JSON.stringify(users));
    } catch (e) {
      console.error("Failed to save user database:", e);
    }
  };

  const clearFormState = () => {
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      setFirmName('');
      setError(null);
      setSuccess(null);
  }

  const handleViewChange = (newView: AuthView) => {
      setView(newView);
      clearFormState();
  };

  const handleSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const users = getUsers();
    const normalizedEmail = email.trim().toLowerCase();
    
    const user = users.find(u => u && u.email && u.email.trim().toLowerCase() === normalizedEmail);

    if (user && user.password === password) {
      onLogin({ email: user.email, firmName: user.firmName }, rememberMe);
    } else {
      setError("Invalid email or password. Please try again.");
    }
  };
  
  const handleSignUp = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    const users = getUsers();
    const normalizedEmail = email.trim().toLowerCase();

    if (users.some(u => u && u.email && u.email.trim().toLowerCase() === normalizedEmail)) {
      setError("An account with this email already exists.");
      return;
    }

    const newUser: UserCredentials = { email: normalizedEmail, password, firmName: firmName.trim() };
    saveUsers([...users, newUser]);
    // For sign-up, default to remembering the user for a better experience.
    onLogin({ email: newUser.email, firmName: newUser.firmName }, true);
  };
  
  const handleForgotPassword = (e: React.FormEvent) => {
      e.preventDefault();
      setError(null);
      setSuccess(null);
      const users = getUsers();
      const normalizedEmail = email.trim().toLowerCase();
      
      if (forgotPasswordStep === 'enterEmail') {
          const userExists = users.some(u => u && u.email && u.email.trim().toLowerCase() === normalizedEmail);
          if (userExists) {
              setEmailToReset(normalizedEmail);
              setForgotPasswordStep('resetPassword');
              setPassword(''); // Clear password field for new entry
          } else {
              setError("No account found with that email address.");
          }
      } else { // resetPassword step
          if (password !== confirmPassword) {
              setError("New passwords do not match.");
              return;
          }
          const updatedUsers = users.map(u => {
              if (u && u.email && u.email.trim().toLowerCase() === emailToReset) {
                  return { ...u, password: password };
              }
              return u;
          });
          saveUsers(updatedUsers);
          setSuccess("Password has been reset successfully. Please sign in.");
          setView('signIn');
          clearFormState();
          setForgotPasswordStep('enterEmail');
      }
  };

  const handleDismissConsent = () => {
      try {
        window.localStorage.setItem('mavericks-consent', 'true');
        setShowConsent(false);
      } catch (error) {
        console.error("Could not save consent to localStorage", error);
        setShowConsent(false);
      }
  }

  const renderSignInForm = () => (
      <form onSubmit={handleSignIn} className="space-y-4">
        <div>
          <label htmlFor="email-signin" className="sr-only">Email address</label>
          <input id="email-signin" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 placeholder-gray-500" placeholder="Email address"/>
        </div>
        <div>
          <label htmlFor="password-signin" className="sr-only">Password</label>
          <input id="password-signin" name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 placeholder-gray-500" placeholder="Password"/>
        </div>
        <div className="flex items-center justify-between">
            <div className="flex items-center">
                <input id="remember-me" name="remember-me" type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="h-4 w-4 rounded border-gray-600 text-yellow-400 focus:ring-yellow-500 bg-gray-700"/>
                <label htmlFor="remember-me" className="ml-2 block text-sm text-gray-400">Remember me</label>
            </div>
            <div className="text-sm">
                <button type="button" onClick={() => handleViewChange('forgotPassword')} className="font-semibold text-yellow-400 hover:text-yellow-300">Forgot Password?</button>
            </div>
        </div>
        <div className="pt-2">
          <button type="submit" className="w-full bg-yellow-400 text-gray-900 font-bold py-3 px-4 rounded-lg hover:bg-yellow-300 transition-colors duration-200">Sign In</button>
        </div>
      </form>
  );

  const renderSignUpForm = () => (
      <form onSubmit={handleSignUp} className="space-y-4">
        <div>
          <label htmlFor="firm-name" className="sr-only">Law Firm or Counsel's Name</label>
          <input id="firm-name" name="firm-name" type="text" autoComplete="organization" value={firmName} onChange={(e) => setFirmName(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 placeholder-gray-500" placeholder="Law Firm or Counsel's Name" />
        </div>
        <div>
          <label htmlFor="email-signup" className="sr-only">Email address</label>
          <input id="email-signup" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 placeholder-gray-500" placeholder="Email address" />
        </div>
        <div>
          <label htmlFor="password-signup" className="sr-only">Password</label>
          <input id="password-signup" name="password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 placeholder-gray-500" placeholder="Password" />
        </div>
        <div>
          <label htmlFor="confirm-password" className="sr-only">Confirm Password</label>
          <input id="confirm-password" name="confirm-password" type="password" autoComplete="new-password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 placeholder-gray-500" placeholder="Confirm Password" />
        </div>
        <div className="pt-2">
          <button type="submit" className="w-full bg-yellow-400 text-gray-900 font-bold py-3 px-4 rounded-lg hover:bg-yellow-300 transition-colors duration-200">Create Account</button>
        </div>
      </form>
  );

  const renderForgotPasswordForm = () => (
      <form onSubmit={handleForgotPassword} className="space-y-4">
          {forgotPasswordStep === 'enterEmail' ? (
              <>
                <p className="text-sm text-gray-400 text-center">Enter your account's email and we'll help you reset your password.</p>
                <div>
                    <label htmlFor="email-forgot" className="sr-only">Email address</label>
                    <input id="email-forgot" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 placeholder-gray-500" placeholder="Email address" />
                </div>
                <div className="pt-2">
                    <button type="submit" className="w-full bg-yellow-400 text-gray-900 font-bold py-3 px-4 rounded-lg hover:bg-yellow-300 transition-colors duration-200">Find Account</button>
                </div>
              </>
          ) : (
              <>
                <p className="text-sm text-gray-400 text-center">Enter a new password for <span className="font-bold text-white">{emailToReset}</span>.</p>
                <div>
                  <label htmlFor="password-reset" className="sr-only">New Password</label>
                  <input id="password-reset" name="password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 placeholder-gray-500" placeholder="New Password" />
                </div>
                <div>
                  <label htmlFor="confirm-password-reset" className="sr-only">Confirm New Password</label>
                  <input id="confirm-password-reset" name="confirm-password" type="password" autoComplete="new-password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="w-full bg-gray-800 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700 placeholder-gray-500" placeholder="Confirm New Password" />
                </div>
                <div className="pt-2">
                    <button type="submit" className="w-full bg-yellow-400 text-gray-900 font-bold py-3 px-4 rounded-lg hover:bg-yellow-300 transition-colors duration-200">Reset Password</button>
                </div>
              </>
          )}
      </form>
  );

  const getTitle = () => {
      switch (view) {
          case 'signIn': return 'Sign In';
          case 'signUp': return 'Create Account';
          case 'forgotPassword': return 'Reset Password';
      }
  }

  const renderForm = () => {
      switch (view) {
          case 'signIn': return renderSignInForm();
          case 'signUp': return renderSignUpForm();
          case 'forgotPassword': return renderForgotPasswordForm();
      }
  }

  return (
    <>
    <div className="flex items-center justify-center min-h-screen bg-[#0a192f] p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
            <h1 className="text-4xl font-bold text-white tracking-wider">Mavericks<span className="text-yellow-400">AI</span></h1>
            <p className="text-gray-400 mt-2">AI-Powered Automations for Legal Practitioners</p>
        </div>
        
        <div className="bg-[#112240] p-8 rounded-xl border border-gray-700/50 shadow-2xl">
          <h2 className="text-2xl font-bold text-center text-white mb-6">
            {getTitle()}
          </h2>
          
          {error && <p className="mb-4 text-sm text-red-400 text-center">{error}</p>}
          {success && <p className="mb-4 text-sm text-green-400 text-center">{success}</p>}

          {renderForm()}
          
          <div className="mt-6 text-center">
            <p className="text-sm text-gray-400">
              {view === 'signIn' && "Don't have an account?"}
              {view === 'signUp' && "Already have an account?"}
              {view === 'forgotPassword' && "Remembered your password?"}
              <button onClick={() => handleViewChange(view === 'signIn' || view === 'forgotPassword' ? 'signUp' : 'signIn')} className="ml-2 font-semibold text-yellow-400 hover:text-yellow-300">
                {view === 'signIn' || view === 'forgotPassword' ? 'Sign Up' : 'Sign In'}
              </button>
            </p>
             <p className="text-sm text-gray-400 mt-4">
              <button onClick={() => setShowPolicy(true)} className="font-semibold text-yellow-400 hover:text-yellow-300">
                View Terms & Privacy
              </button>
            </p>
          </div>
        </div>
      </div>
      {showConsent && (
            <div className="fixed bottom-0 left-0 right-0 bg-gray-800 p-4 text-center text-sm text-gray-300 shadow-lg z-50 flex items-center justify-center space-x-4">
                <p>This application uses local browser storage to save your data. By signing in, you agree to our data practices described in our Privacy Policy.</p>
                <button onClick={handleDismissConsent} className="bg-yellow-400 text-gray-900 font-bold py-1 px-4 rounded-lg hover:bg-yellow-300 whitespace-nowrap">
                    Got it!
                </button>
            </div>
        )}
    </div>
    <PolicyModal isOpen={showPolicy} onClose={() => setShowPolicy(false)} />
    </>
  );
};
