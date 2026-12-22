import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { GradeLevel, UserProfile, UserRole } from '../../types';
import { AthenyxRobot } from '../robot/AthenyxRobot';
import { createStudentAccount, createWatcherAccount } from '../../lib/activitySync';
import {
  DEMO_CREDENTIALS,
  DemoCredentialHint,
  demoRegisterAccount,
  demoSignInWithCredentials,
} from '../../lib/demoStore';
import {
  GraduationCap,
  Users,
  BookOpen,
  ArrowRight,
  LogOut,
  AlertCircle,
  Check,
  KeyRound,
} from 'lucide-react';

interface AuthPortalProps {
  firebaseUser: User | null;
  authError: string | null;
  onSignInWithGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onProfileCreated: (profile: UserProfile) => void;
  onDemoAuthenticated: (profile: UserProfile) => void;
  initialRole?: UserRole;
}

const ROLE_OPTIONS: {
  id: UserRole;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'student',
    title: 'Student',
    subtitle: 'Grades 1–5 Learner',
    icon: GraduationCap,
  },
  {
    id: 'teacher',
    title: 'Teacher',
    subtitle: 'Classroom Educator',
    icon: BookOpen,
  },
  {
    id: 'parent',
    title: 'Parent',
    subtitle: 'Family Guardian',
    icon: Users,
  },
];

export const AuthPortal: React.FC<AuthPortalProps> = ({
  firebaseUser,
  authError,
  onSignInWithGoogle,
  onSignOut,
  onProfileCreated,
  onDemoAuthenticated,
  initialRole = 'student',
}) => {
  const [authMode, setAuthMode] = useState<'register' | 'signin'>('register');
  const [selectedRole, setSelectedRole] = useState<UserRole>(initialRole);
  const [displayName, setDisplayName] = useState(
    firebaseUser?.displayName?.split(' ')[0] || ''
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [grade, setGrade] = useState<GradeLevel>(2);
  const [label, setLabel] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setLocalError(null);
    setIsSubmitting(true);
    try {
      await onSignInWithGoogle();
    } catch (err: any) {
      setLocalError(err?.message || 'Could not complete sign in. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCredentialSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (authMode === 'register') {
      const res = demoRegisterAccount({
        role: selectedRole,
        displayName,
        email,
        password,
        grade: selectedRole === 'student' ? grade : undefined,
        label: selectedRole !== 'student' ? label : undefined,
      });
      if (res.ok === false) {
        setLocalError(res.error);
        return;
      }
      onDemoAuthenticated(res.profile);
      return;
    }

    const res = demoSignInWithCredentials({
      email,
      password,
      expectedRole: selectedRole,
    });
    if (res.ok === false) {
      setLocalError(res.error);
      return;
    }
    onDemoAuthenticated(res.profile);
  };

  const handleUseDemo = (cred: DemoCredentialHint) => {
    setLocalError(null);
    setSelectedRole(cred.role);
    setEmail(cred.email);
    setPassword(cred.password);
    setAuthMode('signin');
    const res = demoSignInWithCredentials({
      email: cred.email,
      password: cred.password,
      expectedRole: cred.role,
    });
    if (res.ok === false) {
      setLocalError(res.error);
      return;
    }
    onDemoAuthenticated(res.profile);
  };

  const handleCompleteGoogleOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const cleanName = displayName.trim() || firebaseUser.displayName || 'Explorer';
    if (!cleanName) {
      setLocalError('Please enter a name to continue.');
      return;
    }

    setLocalError(null);
    setIsSubmitting(true);
    try {
      if (selectedRole === 'student') {
        const profile = await createStudentAccount({
          user: firebaseUser,
          displayName: cleanName,
          grade,
        });
        onProfileCreated(profile);
      } else {
        const profile = await createWatcherAccount({
          user: firebaseUser,
          role: selectedRole,
          displayName: cleanName,
          label: label.trim() || undefined,
        });
        onProfileCreated(profile);
      }
    } catch (err: any) {
      setLocalError(err?.message || 'Could not save your account. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const errorText = localError || authError;
  const roleLabel = selectedRole.charAt(0).toUpperCase() + selectedRole.slice(1);

  return (
    <div className="min-h-screen bg-[#f8fafc] flex flex-col justify-center py-8 px-4 sm:px-6">
      <div className="max-w-5xl w-full mx-auto bg-white rounded-3xl border border-slate-200 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Left Visual Column */}
        <div className="lg:col-span-5 bg-slate-50 border-b lg:border-b-0 lg:border-r border-slate-200 p-7 sm:p-9 flex flex-col justify-between gap-7">
          <div className="space-y-1">
            <div className="text-lg font-bold tracking-tight text-slate-900">
              Athenyx Tutor
            </div>
            <p className="text-xs text-slate-500">
              Student-centered learning for Grades 1–5
            </p>
          </div>

          <div className="flex flex-col items-center text-center space-y-4">
            <AthenyxRobot state={firebaseUser ? 'happy' : 'idle'} size="md" />
            <div className="space-y-1.5 max-w-xs">
              <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                {selectedRole === 'student'
                  ? 'Learn Anything. One Question at a Time.'
                  : selectedRole === 'teacher'
                  ? 'Live insight for every young learner.'
                  : 'Stay connected to your child’s curiosity.'}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                {selectedRole === 'student'
                  ? 'Register as a student to chat with Athenyx, take quizzes, and share your 6-character link code.'
                  : 'Register first, then link any student with their private 6-character code to track progress live.'}
              </p>
            </div>
          </div>

          {/* Demo Credentials Showcase */}
          {!firebaseUser && (
            <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Demo Credentials</span>
                </div>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  Code ATH202
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Pre-linked sample accounts synced live across browser tabs. Click to launch any role.
              </p>

              <div className="divide-y divide-slate-100">
                {DEMO_CREDENTIALS.map((cred) => (
                  <div
                    key={cred.role}
                    className="py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-semibold text-slate-900">
                        {cred.role.charAt(0).toUpperCase() + cred.role.slice(1)} ·{' '}
                        <span className="font-normal text-slate-600">{cred.displayName}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        {cred.email}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                        pw: {cred.password}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUseDemo(cred)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-indigo-600 text-white text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0"
                    >
                      Try Demo
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {firebaseUser && (
            <div className="text-xs text-slate-500 flex items-center justify-between border-t border-slate-200/80 pt-4">
              <span>Google Sign-In</span>
              <span aria-hidden="true">·</span>
              <span>Private Link Codes</span>
              <span aria-hidden="true">·</span>
              <span>Cloud Sync</span>
            </div>
          )}
        </div>

        {/* Right Form Column */}
        <div className="lg:col-span-7 p-7 sm:p-9 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-slate-500">
                  {firebaseUser
                    ? 'Step 2 of 2 · Cloud Profile Setup'
                    : authMode === 'register'
                    ? 'Step 1 of 2 · Create Account'
                    : 'Welcome Back'}
                </p>
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                  {firebaseUser
                    ? `Set up your ${selectedRole} account`
                    : authMode === 'register'
                    ? 'Register your role first'
                    : `Sign in as a ${selectedRole}`}
                </h1>
              </div>

              {!firebaseUser && (
                <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200/70 self-start sm:self-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setLocalError(null);
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      authMode === 'register'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Register
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signin');
                      setLocalError(null);
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      authMode === 'signin'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Sign In
                  </button>
                </div>
              )}
            </div>

            {/* Role Selector Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {ROLE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = selectedRole === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSelectedRole(opt.id);
                      setLocalError(null);
                    }}
                    className={`text-left p-4 rounded-2xl border transition-colors flex flex-col gap-2 ${
                      active
                        ? 'bg-indigo-50/70 border-indigo-600 text-slate-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <Icon
                        className={`w-5 h-5 ${
                          active ? 'text-indigo-600' : 'text-slate-500'
                        }`}
                      />
                      {active && <Check className="w-4 h-4 text-indigo-600" />}
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {opt.title}
                      </div>
                      <div className="text-xs text-slate-500">{opt.subtitle}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {errorText && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{errorText}</span>
              </div>
            )}

            {!firebaseUser ? (
              <div className="space-y-5">
                <form onSubmit={handleCredentialSubmit} className="space-y-4">
                  {authMode === 'register' && (
                    <div>
                      <label
                        htmlFor="auth-name"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        {selectedRole === 'student'
                          ? 'Student Name or Nickname'
                          : selectedRole === 'teacher'
                          ? 'Teacher Name'
                          : 'Parent or Guardian Name'}
                      </label>
                      <input
                        id="auth-name"
                        type="text"
                        required
                        maxLength={80}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={
                          selectedRole === 'student'
                            ? 'e.g., Arjun'
                            : selectedRole === 'teacher'
                            ? 'e.g., Mr. Rivera'
                            : 'e.g., Meera'
                        }
                        className="w-full px-4 py-2.5 bg-white rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none text-sm text-slate-900"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="auth-email"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Email Address
                      </label>
                      <input
                        id="auth-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={
                          selectedRole === 'student'
                            ? 'student@example.com'
                            : selectedRole === 'teacher'
                            ? 'teacher@school.edu'
                            : 'parent@example.com'
                        }
                        className="w-full px-4 py-2.5 bg-white rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none text-sm text-slate-900"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="auth-password"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Password
                      </label>
                      <input
                        id="auth-password"
                        type="password"
                        required
                        minLength={4}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 4 characters"
                        className="w-full px-4 py-2.5 bg-white rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none text-sm text-slate-900"
                      />
                    </div>
                  </div>

                  {authMode === 'register' && selectedRole === 'student' && (
                    <div>
                      <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Select Grade Level
                      </span>
                      <div className="grid grid-cols-5 gap-2">
                        {([1, 2, 3, 4, 5] as GradeLevel[]).map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => setGrade(g)}
                            className={`py-2.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                              grade === g
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            Grade {g}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {authMode === 'register' && selectedRole !== 'student' && (
                    <div>
                      <label
                        htmlFor="auth-label"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        {selectedRole === 'teacher'
                          ? 'Class or Subject (optional)'
                          : 'Relationship to Student (optional)'}
                      </label>
                      <input
                        id="auth-label"
                        type="text"
                        maxLength={60}
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                        placeholder={
                          selectedRole === 'teacher'
                            ? 'e.g., Grade 2 Science'
                            : 'e.g., Mom, Dad, Guardian'
                        }
                        className="w-full px-4 py-2.5 bg-white rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none text-sm text-slate-900"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>
                      {authMode === 'register'
                        ? `Register as ${roleLabel}`
                        : `Sign In as ${roleLabel}`}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                {/* Subtle Divider for Google Cloud Sign-In */}
                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200" />
                  <span className="flex-shrink mx-3 text-[11px] text-slate-400">
                    Or continue with Google for cross-device cloud sync
                  </span>
                  <div className="flex-grow border-t border-slate-200" />
                </div>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleGoogleLogin}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <span>
                    {isSubmitting
                      ? 'Connecting to Google...'
                      : `Continue as ${roleLabel} with Google`}
                  </span>
                </button>
              </div>
            ) : (
              <form onSubmit={handleCompleteGoogleOnboarding} className="space-y-4">
                <div className="text-xs text-slate-500 flex items-center justify-between border-b border-slate-100 pb-3">
                  <span>Signed in as {firebaseUser.email}</span>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Switch Account</span>
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="onboard-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    {selectedRole === 'student'
                      ? 'Student First Name or Nickname'
                      : selectedRole === 'teacher'
                      ? 'Teacher Name'
                      : 'Parent or Guardian Name'}
                  </label>
                  <input
                    id="onboard-name"
                    type="text"
                    required
                    maxLength={80}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={
                      selectedRole === 'student'
                        ? 'e.g., Maya'
                        : selectedRole === 'teacher'
                        ? 'e.g., Ms. Patel'
                        : 'e.g., Priya'
                    }
                    className="w-full px-4 py-2.5 bg-white rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none text-sm text-slate-900"
                  />
                </div>

                {selectedRole === 'student' ? (
                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Select Grade Level
                    </span>
                    <div className="grid grid-cols-5 gap-2">
                      {([1, 2, 3, 4, 5] as GradeLevel[]).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGrade(g)}
                          className={`py-2.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                            grade === g
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          Grade {g}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="onboard-label"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      {selectedRole === 'teacher'
                        ? 'Class or Subject (optional)'
                        : 'Relationship to Student (optional)'}
                    </label>
                    <input
                      id="onboard-label"
                      type="text"
                      maxLength={60}
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      placeholder={
                        selectedRole === 'teacher'
                          ? 'e.g., Grade 2 Science'
                          : 'e.g., Mom, Dad, Guardian'
                      }
                      className="w-full px-4 py-2.5 bg-white rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none text-sm text-slate-900"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting || !displayName.trim()}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <span>
                    {isSubmitting
                      ? 'Creating account...'
                      : `Create ${roleLabel} Account`}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              {authMode === 'register'
                ? 'Local demo accounts sync instantly across tabs on this device.'
                : 'Try the pre-seeded Demo Credentials on the left to explore immediately.'}
            </span>
            <span className="text-slate-400">
              Google Sign-In syncs across devices
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
