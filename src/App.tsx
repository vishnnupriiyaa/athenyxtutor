import React, { useState, useEffect, useCallback } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  GradeLevel,
  SubjectId,
  RobotState,
  StudentProgress,
  ParentSettings,
  SubjectMeta,
  UserProfile,
  StudentWorkspace,
  GuardianNote,
} from './types';
import { SUBJECTS, GRADE_CURRICULA } from './lib/curriculum';
import { auth, db, googleProvider } from './lib/firebase';
import {
  fetchUserProfile,
  logStudentActivity,
  markNoteRead,
  saveTutorMessage,
  syncStudentWorkspacePatch,
  updateStudentGradeAndName,
  workspaceToProgress,
} from './lib/activitySync';
import {
  clearActiveDemoSession,
  demoGetStudentNotes,
  demoGetStudentWorkspace,
  demoLogActivity,
  demoMarkNoteRead,
  demoSaveMessage,
  demoUpdateStudentWorkspace,
  getActiveDemoProfile,
  isDemoUid,
  subscribeDemoStore,
} from './lib/demoStore';
import { AthenyxRobot } from './components/robot/AthenyxRobot';
import { GradeSelector } from './components/ui/GradeSelector';
import { TutorChat } from './components/chat/TutorChat';
import { InteractiveQuiz } from './components/quiz/InteractiveQuiz';
import { ProgressOverview } from './components/dashboard/ProgressOverview';
import { ParentSettingsModal } from './components/dashboard/ParentSettingsModal';
import { CurriculumTopicModal } from './components/curriculum/CurriculumTopicModal';
import { AuthPortal } from './components/auth/AuthPortal';
import { WatcherDashboard } from './components/dashboard/WatcherDashboard';
import { StudentAccountModal } from './components/dashboard/StudentAccountPanel';
import { useVoice } from './hooks/useVoice';
import { playSound } from './lib/sound';
import {
  MessageSquare,
  Trophy,
  BarChart3,
  Home,
  ShieldCheck,
  Volume2,
  VolumeX,
  Mic,
  Star,
  ArrowRight,
  Send,
  UserCircle,
  Bell,
} from 'lucide-react';

function getSubjectTitle(subjectId: SubjectId): string {
  return SUBJECTS.find((s) => s.id === subjectId)?.title || subjectId;
}

export default function App() {
  // --- Auth & Role State ---
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [unreadNotes, setUnreadNotes] = useState<GuardianNote[]>([]);

  // --- Student Workspace State ---
  const [activeTab, setActiveTab] = useState<'home' | 'chat' | 'quiz' | 'progress'>('home');
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string | null>(null);
  const [quickQuestion, setQuickQuestion] = useState('');
  const [finalVoiceTrigger, setFinalVoiceTrigger] = useState<{ id: number; text: string } | null>(null);

  const [selectedGrade, setSelectedGrade] = useState<GradeLevel>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('athenyx_grade');
      if (saved) {
        const num = Number(saved);
        if (num >= 1 && num <= 5) return num as GradeLevel;
      }
    }
    return 2;
  });

  const [selectedSubject, setSelectedSubject] = useState<SubjectId>('science');
  const [robotState, setRobotState] = useState<RobotState>('idle');
  const [isParentModalOpen, setIsParentModalOpen] = useState(false);
  const [selectedTopicSubject, setSelectedTopicSubject] = useState<SubjectMeta | null>(null);

  const [progress, setProgress] = useState<StudentProgress>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('athenyx_progress');
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {
          // ignore
        }
      }
    }
    return {
      starsEarned: 0,
      quizzesCompleted: 0,
      questionsAnswered: 0,
      correctAnswers: 0,
      completedLessons: [],
      masteredTopics: [],
      needsPractice: [],
      minutesSpentToday: 0,
      dailyGoalMinutes: 15,
      lastActiveDate: new Date().toISOString().split('T')[0],
    };
  });

  const [parentSettings, setParentSettings] = useState<ParentSettings>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('athenyx_parent_settings');
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {
          // ignore
        }
      }
    }
    return {
      dailyGoalMinutes: 15,
      voiceSpeed: 0.95,
      voicePitch: 1.1,
      soundEffectsEnabled: true,
      autoSpeakResponses: true,
      strictSafetyFilter: true,
      studentNickname: '',
    };
  });

  const studentUid = userProfile?.role === 'student' ? userProfile.uid : null;
  const isDemoStudent = isDemoUid(studentUid);

  // --- Subscribe to Firebase Auth (falling back to restored local demo session) ---
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      if (user) {
        clearActiveDemoSession();
        setProfileLoading(true);
        try {
          const prof = await fetchUserProfile(user.uid);
          setUserProfile(prof);
          if (prof?.role === 'student' && prof.grade) {
            setSelectedGrade(prof.grade);
          }
        } catch (err: any) {
          console.error('Error loading user profile:', err);
          setAuthError('Could not load your account profile. Please try again.');
          setUserProfile(null);
        } finally {
          setProfileLoading(false);
        }
      } else {
        const demoProf = getActiveDemoProfile();
        setUserProfile(demoProf);
        if (demoProf?.role === 'student' && demoProf.grade) {
          setSelectedGrade(demoProf.grade);
        }
        if (!demoProf) {
          setUnreadNotes([]);
        }
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // --- Live Sync Student Workspace & Unread Notes ---
  useEffect(() => {
    if (!authReady || !studentUid) return;

    if (isDemoStudent) {
      const refresh = () => {
        const ws = demoGetStudentWorkspace(studentUid);
        if (ws) {
          setProgress(workspaceToProgress(ws));
          setParentSettings((prev) => ({
            ...prev,
            dailyGoalMinutes: ws.dailyGoalMinutes || prev.dailyGoalMinutes,
            studentNickname: ws.displayName || prev.studentNickname,
          }));
        }
        setUnreadNotes(demoGetStudentNotes(studentUid).filter((n) => !n.isRead));
      };
      refresh();
      return subscribeDemoStore(refresh);
    }

    const unsubWs = onSnapshot(
      doc(db, 'students', studentUid),
      (snap) => {
        if (snap.exists()) {
          const ws = snap.data() as StudentWorkspace;
          setProgress(workspaceToProgress(ws));
          setParentSettings((prev) => ({
            ...prev,
            dailyGoalMinutes: ws.dailyGoalMinutes || prev.dailyGoalMinutes,
            studentNickname: ws.displayName || prev.studentNickname,
          }));
        }
      },
      (err) => console.error('Student workspace listener error:', err)
    );

    const unsubNotes = onSnapshot(
      query(
        collection(db, 'students', studentUid, 'notes'),
        orderBy('createdAt', 'desc'),
        limit(20)
      ),
      (snap) => {
        setUnreadNotes(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as GuardianNote) }))
            .filter((n) => !n.isRead)
        );
      },
      (err) => console.warn('Unread notes listener notice:', err?.message)
    );

    return () => {
      unsubWs();
      unsubNotes();
    };
  }, [authReady, studentUid, isDemoStudent]);

  // Persist local guest preferences
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('athenyx_grade', String(selectedGrade));
    }
  }, [selectedGrade]);

  useEffect(() => {
    if (!studentUid && typeof window !== 'undefined') {
      localStorage.setItem('athenyx_progress', JSON.stringify(progress));
    }
  }, [progress, studentUid]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('athenyx_parent_settings', JSON.stringify(parentSettings));
    }
  }, [parentSettings]);

  // Track active learning minutes and sync every minute for signed-in students
  useEffect(() => {
    if (!studentUid) return;
    const timer = setInterval(() => {
      setProgress((prev) => {
        const nextMinutes = Math.min(1440, prev.minutesSpentToday + 1);
        const today = new Date().toISOString().split('T')[0];
        if (isDemoStudent) {
          demoUpdateStudentWorkspace(studentUid, {
            minutesSpentToday: nextMinutes,
            lastActiveDate: today,
          });
        } else {
          void syncStudentWorkspacePatch(studentUid, {
            minutesSpentToday: nextMinutes,
            lastActiveDate: today,
          }).catch(() => {});
        }
        return {
          ...prev,
          minutesSpentToday: nextMinutes,
        };
      });
    }, 60000);
    return () => clearInterval(timer);
  }, [studentUid, isDemoStudent]);

  // Update live "currentActivity" whenever tab or subject changes for signed-in student
  useEffect(() => {
    if (!studentUid) return;
    const subjectTitle = getSubjectTitle(selectedSubject);
    const activityLabel =
      activeTab === 'home'
        ? 'Exploring Dashboard'
        : activeTab === 'chat'
        ? `AI Tutor · ${subjectTitle}`
        : activeTab === 'quiz'
        ? `Practice Quiz · ${subjectTitle}`
        : 'Viewing Progress';
    if (isDemoStudent) {
      demoUpdateStudentWorkspace(studentUid, { currentActivity: activityLabel });
    } else {
      void syncStudentWorkspacePatch(studentUid, {
        currentActivity: activityLabel,
      }).catch(() => {});
    }
  }, [studentUid, isDemoStudent, activeTab, selectedSubject]);

  const {
    isListening,
    isSpeaking,
    transcript: voiceTranscript,
    startListening,
    stopListening,
    speakText,
    stopSpeaking,
    voiceError,
  } = useVoice({
    pitch: parentSettings.voicePitch,
    rate: parentSettings.voiceSpeed,
    onTranscript: (finalText) => {
      if (finalText && finalText.trim()) {
        setActiveTab('chat');
        setFinalVoiceTrigger({ id: Date.now(), text: finalText.trim() });
      }
    },
    onSpeechStart: () => setRobotState('speaking'),
    onSpeechEnd: () => setRobotState('idle'),
  });

  useEffect(() => {
    if (isListening) {
      setRobotState('listening');
    } else if (!isSpeaking && robotState === 'listening') {
      setRobotState('idle');
    }
  }, [isListening, isSpeaking, robotState]);

  const handleSignInWithGoogle = async () => {
    setAuthError(null);
    await signInWithPopup(auth, googleProvider);
  };

  const handleSignOut = async () => {
    stopSpeaking();
    stopListening();
    if (isDemoUid(userProfile?.uid)) {
      clearActiveDemoSession();
    } else if (firebaseUser) {
      await firebaseSignOut(auth);
    }
    setUserProfile(null);
    setUnreadNotes([]);
    setIsAccountModalOpen(false);
    setActiveTab('home');
  };

  const handleProfileCreated = (profile: UserProfile) => {
    setUserProfile(profile);
    if (profile.role === 'student' && profile.grade) {
      setSelectedGrade(profile.grade);
    }
  };

  const handleDemoAuthenticated = (profile: UserProfile) => {
    setAuthError(null);
    setUserProfile(profile);
    if (profile.role === 'student' && profile.grade) {
      setSelectedGrade(profile.grade);
    }
    setActiveTab('home');
  };

  const handleTabChange = (nextTab: 'home' | 'chat' | 'quiz' | 'progress') => {
    if (nextTab !== 'chat') {
      if (isListening) stopListening();
      if (isSpeaking) stopSpeaking();
    }
    setActiveTab(nextTab);
  };

  const handleGradeChange = (nextGrade: GradeLevel) => {
    setSelectedGrade(nextGrade);
    if (!studentUid) return;
    const act = {
      type: 'grade_change' as const,
      subject: selectedSubject,
      grade: nextGrade,
      title: `Switched to Grade ${nextGrade}`,
      detail: `Changed learning level to Grade ${nextGrade}.`,
    };
    if (isDemoStudent) {
      demoUpdateStudentWorkspace(studentUid, { grade: nextGrade });
      demoLogActivity(studentUid, act);
    } else {
      void updateStudentGradeAndName({
        studentUid,
        linkCode: userProfile?.linkCode,
        grade: nextGrade,
      }).catch(() => {});
      void logStudentActivity(studentUid, act).catch(() => {});
    }
  };

  const handleQuizAnswer = useCallback(
    (payload: {
      question: string;
      topic: string;
      subject: SubjectId;
      grade: GradeLevel;
      isCorrect: boolean;
    }) => {
      setProgress((prev) => {
        const next: StudentProgress = {
          ...prev,
          questionsAnswered: prev.questionsAnswered + 1,
          correctAnswers: prev.correctAnswers + (payload.isCorrect ? 1 : 0),
          starsEarned: prev.starsEarned + (payload.isCorrect ? 1 : 0),
        };
        if (studentUid) {
          const patch = {
            questionsAnswered: next.questionsAnswered,
            correctAnswers: next.correctAnswers,
            starsEarned: next.starsEarned,
          };
          if (isDemoStudent) {
            demoUpdateStudentWorkspace(studentUid, patch);
          } else {
            void syncStudentWorkspacePatch(studentUid, patch).catch(() => {});
          }
        }
        return next;
      });

      if (studentUid) {
        const act = {
          type: 'quiz_answer' as const,
          subject: payload.subject,
          grade: payload.grade,
          title: payload.isCorrect
            ? `Answered correctly: ${payload.topic}`
            : `Tried question: ${payload.topic}`,
          detail: payload.question,
          isCorrect: payload.isCorrect,
        };
        if (isDemoStudent) {
          demoLogActivity(studentUid, act);
        } else {
          void logStudentActivity(studentUid, act).catch(() => {});
        }
      }
    },
    [studentUid, isDemoStudent]
  );

  const handleQuizComplete = useCallback(
    (payload: {
      subject: SubjectId;
      grade: GradeLevel;
      score: number;
      total: number;
      topicsMastered: string[];
      topicsToReview: string[];
    }) => {
      setProgress((prev) => {
        const nextMastered = Array.from(
          new Set([...prev.masteredTopics, ...payload.topicsMastered])
        ).slice(0, 30);
        const nextPractice = Array.from(
          new Set([...prev.needsPractice, ...payload.topicsToReview])
        )
          .filter((t) => !payload.topicsMastered.includes(t))
          .slice(0, 30);
        const next: StudentProgress = {
          ...prev,
          quizzesCompleted: prev.quizzesCompleted + 1,
          masteredTopics: nextMastered,
          needsPractice: nextPractice,
        };
        if (studentUid) {
          const patch = {
            quizzesCompleted: next.quizzesCompleted,
            masteredTopics: nextMastered,
            needsPractice: nextPractice,
          };
          if (isDemoStudent) {
            demoUpdateStudentWorkspace(studentUid, patch);
          } else {
            void syncStudentWorkspacePatch(studentUid, patch).catch(() => {});
          }
        }
        return next;
      });

      if (studentUid) {
        const act = {
          type: 'quiz_complete' as const,
          subject: payload.subject,
          grade: payload.grade,
          title: `Completed ${getSubjectTitle(payload.subject)} Quiz`,
          detail: `Scored ${payload.score} out of ${payload.total}.`,
          score: payload.score,
          total: payload.total,
        };
        if (isDemoStudent) {
          demoLogActivity(studentUid, act);
        } else {
          void logStudentActivity(studentUid, act).catch(() => {});
        }
      }
    },
    [studentUid, isDemoStudent]
  );

  const handleChildMessageSent = useCallback(
    (text: string, subject: SubjectId, grade: GradeLevel) => {
      if (!studentUid) return;
      const msg = { sender: 'child' as const, text, subject, grade };
      const act = {
        type: 'chat_question' as const,
        subject,
        grade,
        title: `Asked Athenyx (${getSubjectTitle(subject)})`,
        detail: text.slice(0, 400),
      };
      if (isDemoStudent) {
        demoSaveMessage(studentUid, msg);
        demoLogActivity(studentUid, act);
      } else {
        void saveTutorMessage(studentUid, msg).catch(() => {});
        void logStudentActivity(studentUid, act).catch(() => {});
      }
    },
    [studentUid, isDemoStudent]
  );

  const handleRobotMessageComplete = useCallback(
    (text: string, subject: SubjectId, grade: GradeLevel) => {
      if (!studentUid) return;
      const msg = { sender: 'robot' as const, text, subject, grade };
      if (isDemoStudent) {
        demoSaveMessage(studentUid, msg);
      } else {
        void saveTutorMessage(studentUid, msg).catch(() => {});
      }
    },
    [studentUid, isDemoStudent]
  );

  const handleHeroVoiceClick = () => {
    setActiveTab('chat');
    setTimeout(() => {
      startListening();
    }, 150);
  };

  const launchChatWithPrompt = useCallback((promptText: string) => {
    if (!promptText.trim()) return;
    setPendingChatPrompt(promptText.trim());
    setActiveTab('chat');
  }, []);

  const handlePendingPromptConsumed = useCallback(() => {
    setPendingChatPrompt(null);
  }, []);

  const handleQuickQuestionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickQuestion.trim()) return;
    const question = quickQuestion.trim();
    setQuickQuestion('');
    launchChatWithPrompt(question);
  };

  const handleRobotGreetingSpeak = () => {
    const greetings = [
      `Hi there! I am Athenyx, your AI learning buddy! Ask me anything about science, math, or reading, and I'll explain it clearly for you!`,
      `Hello Explorer! Welcome to Grade ${selectedGrade}. What exciting question shall we discover together today?`,
      `Beep boop! Learning is an adventure. Tap the microphone or type any school question!`,
    ];
    const phrase = greetings[Math.floor(Math.random() * greetings.length)];
    speakText(phrase);
    if (parentSettings.soundEffectsEnabled) playSound.robotChirp();
  };

  const handleUpdateParentSettings = (nextSettings: ParentSettings) => {
    setParentSettings(nextSettings);
    if (!studentUid) return;
    const patch = {
      dailyGoalMinutes: nextSettings.dailyGoalMinutes,
      ...(nextSettings.studentNickname.trim()
        ? { displayName: nextSettings.studentNickname.trim() }
        : {}),
    };
    if (isDemoStudent) {
      demoUpdateStudentWorkspace(studentUid, patch);
    } else {
      void syncStudentWorkspacePatch(studentUid, patch).catch(() => {});
    }
  };

  const handleClearAllData = () => {
    if (typeof window !== 'undefined') {
      localStorage.clear();
      window.location.reload();
    }
  };

  // --- Auth Loading Gate ---
  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <AthenyxRobot state="thinking" size="sm" />
          <p className="text-xs font-medium text-slate-500">
            Loading Athenyx Tutor...
          </p>
        </div>
      </div>
    );
  }

  // --- Role Portal: Require Register / Sign In (Student, Teacher, or Parent) ---
  if (!userProfile || (firebaseUser && !userProfile)) {
    return (
      <AuthPortal
        firebaseUser={firebaseUser}
        authError={authError}
        onSignInWithGoogle={handleSignInWithGoogle}
        onSignOut={handleSignOut}
        onProfileCreated={handleProfileCreated}
        onDemoAuthenticated={handleDemoAuthenticated}
      />
    );
  }

  // --- Teacher or Parent Live Dashboard ---
  if (userProfile && (userProfile.role === 'teacher' || userProfile.role === 'parent')) {
    return <WatcherDashboard profile={userProfile} onSignOut={handleSignOut} />;
  }

  // --- Student Dashboard (Authenticated Student or Guest Preview) ---
  const gradeInfo = GRADE_CURRICULA[selectedGrade];
  const greetingName =
    userProfile?.displayName || parentSettings.studentNickname || 'Explorer';

  return (
    <div className="min-h-screen flex flex-col bg-[#f8fafc] text-slate-800">
      {/* Top Bar (3-zone contract) */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4 md:gap-8">
          <button
            type="button"
            onClick={() => handleTabChange('home')}
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
          >
            Athenyx Tutor
          </button>

          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => handleTabChange('home')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'home' ? 'text-indigo-600 font-semibold' : 'hover:text-slate-900'
              }`}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('chat')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'chat' ? 'text-indigo-600 font-semibold' : 'hover:text-slate-900'
              }`}
            >
              AI Tutor
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('quiz')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'quiz' ? 'text-indigo-600 font-semibold' : 'hover:text-slate-900'
              }`}
            >
              Practice
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('progress')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'progress' ? 'text-indigo-600 font-semibold' : 'hover:text-slate-900'
              }`}
            >
              Progress
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setIsAccountModalOpen(true)}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 min-h-[38px] sm:min-h-0 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <UserCircle className="w-4 h-4 shrink-0" />
              <span className="font-mono tabular-nums">
                {userProfile.linkCode ? userProfile.linkCode : 'Account'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        className={`flex-1 max-w-7xl w-full mx-auto flex flex-col ${
          activeTab === 'chat'
            ? 'p-2 sm:p-6 md:p-8 pb-[76px] md:pb-8'
            : 'p-4 sm:p-6 md:p-8 pb-24 md:pb-8'
        }`}
      >
        {/* TAB 1: HOME DASHBOARD */}
        {activeTab === 'home' && (
          <div className="space-y-8 animate-fade-in">
            {/* Unread Notes from Teacher or Parent */}
            {unreadNotes.length > 0 && (
              <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Bell className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-slate-800 space-y-0.5">
                    <div className="font-semibold text-slate-900">
                      New note from {unreadNotes[0].authorName} (
                      {unreadNotes[0].authorRole === 'teacher' ? 'Teacher' : 'Parent'})
                    </div>
                    <p className="text-slate-700">{unreadNotes[0].text}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {unreadNotes[0].id && studentUid && (
                    <button
                      type="button"
                      onClick={() =>
                        isDemoStudent
                          ? demoMarkNoteRead(studentUid, unreadNotes[0].id!)
                          : markNoteRead(studentUid, unreadNotes[0].id!)
                      }
                      className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 whitespace-nowrap shrink-0"
                    >
                      Mark Read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsAccountModalOpen(true)}
                    className="text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
                  >
                    View All ({unreadNotes.length})
                  </button>
                </div>
              </div>
            )}

            {/* Utility bar below header (stars, voice toggle, parent settings) */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">Grade {selectedGrade}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums text-slate-700 font-medium">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                  <span>{progress.starsEarned} Stars</span>
                </span>
                {userProfile?.linkCode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setIsAccountModalOpen(true)}
                      className="font-mono text-indigo-600 hover:text-indigo-800 font-semibold tabular-nums whitespace-nowrap shrink-0"
                    >
                      Share Code {userProfile.linkCode}
                    </button>
                  </>
                )}
                {isDemoStudent && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-500">Demo Account</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    if (isSpeaking) stopSpeaking();
                    else handleRobotGreetingSpeak();
                  }}
                  className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-900 font-medium whitespace-nowrap shrink-0"
                >
                  {isSpeaking ? (
                    <>
                      <VolumeX className="w-4 h-4 text-rose-600" />
                      <span>Stop Voice</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4" />
                      <span>Hear Athenyx</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setIsParentModalOpen(true)}
                  className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-900 font-medium whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Settings</span>
                </button>
              </div>
            </div>

            {/* Architectural Hero Banner */}
            <div className="relative rounded-2xl sm:rounded-3xl bg-white border border-slate-200/80 p-5 sm:p-8 lg:p-10 shadow-xs overflow-hidden">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-center">
                {/* Left Text */}
                <div className="md:col-span-7 space-y-4 sm:space-y-5 order-2 md:order-1">
                  <div className="text-xs font-semibold text-slate-500 flex flex-wrap items-center gap-2">
                    <span>Elementary AI Learning Companion</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-indigo-600 font-semibold">Grades 1–5</span>
                  </div>

                  <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight leading-tight [text-wrap:balance]">
                    Hi, {greetingName}. What shall we learn today?
                  </h1>

                  <p className="text-slate-600 text-sm sm:text-base leading-relaxed max-w-xl">
                    Athenyx is your friendly animated robot teacher. Ask any question aloud or type below for instant step-by-step explanations.
                  </p>

                  {/* Instant Ask Question Bar */}
                  <form onSubmit={handleQuickQuestionSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 max-w-xl">
                    <input
                      type="text"
                      value={quickQuestion}
                      onChange={(e) => setQuickQuestion(e.target.value)}
                      placeholder={`Ask a Grade ${selectedGrade} question...`}
                      className="flex-1 min-w-0 px-4 py-3 min-h-[44px] bg-slate-50/70 rounded-xl border border-slate-200 focus:bg-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none text-base sm:text-sm text-slate-900 placeholder:text-slate-400"
                    />
                    <button
                      type="submit"
                      disabled={!quickQuestion.trim()}
                      className="inline-flex items-center justify-center gap-1.5 px-5 py-3 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Ask</span>
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                    <button
                      type="button"
                      onClick={handleHeroVoiceClick}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors whitespace-nowrap shrink-0"
                    >
                      <Mic className="w-4 h-4 text-sky-300 shrink-0" />
                      <span>Talk to Athenyx</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTabChange('chat')}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 min-h-[44px] rounded-xl bg-white border border-slate-200 hover:border-slate-300 text-slate-800 font-semibold text-xs sm:text-sm transition-colors shadow-2xs whitespace-nowrap shrink-0"
                    >
                      <MessageSquare className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>Open Tutor Chat</span>
                    </button>
                  </div>

                  {/* Daily Target Progress Strip */}
                  <div className="pt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-500 border-t border-slate-100">
                    <span className="font-medium text-slate-700 whitespace-nowrap">Daily Target:</span>
                    <div className="flex-1 min-w-[100px] max-w-xs bg-slate-100 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-indigo-600 h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(
                            100,
                            (progress.minutesSpentToday / (progress.dailyGoalMinutes || parentSettings.dailyGoalMinutes)) * 100
                          )}%`,
                        }}
                      />
                    </div>
                    <span className="tabular-nums whitespace-nowrap">
                      {progress.minutesSpentToday} / {progress.dailyGoalMinutes || parentSettings.dailyGoalMinutes}m
                    </span>
                  </div>
                </div>

                {/* Right Robot Viewport */}
                <div className="md:col-span-5 flex flex-col items-center justify-center p-1 sm:p-4 order-1 md:order-2">
                  <AthenyxRobot
                    state={robotState}
                    size="hero"
                    showStatusBadge
                    onClick={() => {
                      if (parentSettings.soundEffectsEnabled) playSound.robotChirp();
                      handleRobotGreetingSpeak();
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleRobotGreetingSpeak}
                    className="mt-2 sm:mt-3 text-xs text-indigo-600 hover:text-indigo-800 font-semibold transition-colors flex items-center gap-1 min-h-[36px]"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Tap Athenyx to Speak</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Grade Selector Strip */}
            <div className="bg-white p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
              <GradeSelector
                selectedGrade={selectedGrade}
                onSelectGrade={handleGradeChange}
              />
              <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs text-slate-500">
                <span className="font-medium text-slate-700">{gradeInfo.tagline}</span>
                <span className="hidden sm:inline text-slate-400">
                  Focus: {gradeInfo.focusAreas.slice(0, 3).join(' · ')}
                </span>
              </div>
            </div>

            {/* Subject Exploration Section */}
            <div className="space-y-3.5 sm:space-y-4">
              <div className="flex items-end justify-between gap-3 px-1">
                <div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                    Grade {selectedGrade} Subject Adventures
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tap any subject to view topics, practice, or ask questions.
                  </p>
                </div>
                <span className="hidden sm:inline text-xs font-semibold text-slate-500 whitespace-nowrap shrink-0">
                  8 Available Subjects
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {SUBJECTS.map((subj) => (
                  <div
                    key={subj.id}
                    onClick={() => {
                      setSelectedSubject(subj.id);
                      setSelectedTopicSubject(subj);
                      if (studentUid) {
                        const act = {
                          type: 'subject_explore' as const,
                          subject: subj.id,
                          grade: selectedGrade,
                          title: `Explored ${subj.title}`,
                          detail: `Opened Grade ${selectedGrade} ${subj.title} topics.`,
                        };
                        if (isDemoStudent) {
                          demoLogActivity(studentUid, act);
                        } else {
                          void logStudentActivity(studentUid, act).catch(() => {});
                        }
                      }
                    }}
                    className="group bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/80 hover:border-slate-300 shadow-2xs hover:shadow-xs transition-all duration-200 cursor-pointer flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-3 sm:mb-4">
                        <span className="text-2xl p-2 rounded-xl bg-slate-50 group-hover:bg-slate-100 transition-colors">
                          {subj.icon}
                        </span>
                        <span className="text-xs font-semibold text-slate-400 group-hover:text-slate-600 transition-colors">
                          {subj.badge}
                        </span>
                      </div>

                      <h3 className="font-bold text-base text-slate-900 group-hover:text-indigo-600 transition-colors">
                        {subj.title}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        {subj.shortDesc}
                      </p>
                    </div>

                    <div className="mt-4 sm:mt-5 pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-slate-700 group-hover:text-indigo-600">
                      <span>Explore Curriculum</span>
                      <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Practice Banner */}
            <div className="bg-slate-900 text-white rounded-2xl sm:rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-5 sm:gap-6">
              <div className="space-y-1 text-center sm:text-left">
                <div className="text-xs font-semibold text-slate-400">
                  Interactive Practice
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-white">
                  Test Your Knowledge with Athenyx
                </h3>
                <p className="text-xs text-slate-300 max-w-lg mx-auto sm:mx-0">
                  Complete questions curated for Grade {selectedGrade}. Athenyx provides hints and step-by-step explanations.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleTabChange('quiz')}
                className="w-full sm:w-auto px-6 py-3 min-h-[44px] bg-white hover:bg-slate-100 text-slate-900 font-semibold rounded-xl text-xs transition-colors shrink-0 whitespace-nowrap"
              >
                Start Practice Set
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: AI TUTOR CHAT */}
        {activeTab === 'chat' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-6 flex-1 min-h-0 lg:min-h-[620px]">
            <div className="hidden lg:flex lg:col-span-4 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs flex-col items-center justify-between text-center">
              <div className="w-full">
                <div className="flex items-center justify-between mb-4 text-xs font-semibold text-slate-500">
                  <span>AI Tutor Companion</span>
                  <span>Grade {selectedGrade}</span>
                </div>

                <AthenyxRobot
                  state={robotState}
                  size="lg"
                  showStatusBadge
                  onClick={() => {
                    if (parentSettings.soundEffectsEnabled) playSound.robotChirp();
                    handleRobotGreetingSpeak();
                  }}
                />

                <button
                  type="button"
                  onClick={handleRobotGreetingSpeak}
                  className="mt-3 text-xs text-indigo-600 hover:text-indigo-800 font-semibold flex items-center justify-center gap-1.5 w-full"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Tap to Hear Athenyx Speak</span>
                </button>
              </div>

              <div className="w-full bg-slate-50/80 p-4 rounded-2xl border border-slate-100 text-left space-y-2 mt-4 text-xs">
                <div className="font-semibold text-slate-800">
                  Voice & Interaction Guide:
                </div>
                <ul className="text-slate-600 space-y-1 list-disc list-inside text-[11px] leading-relaxed">
                  <li>Athenyx streams answers live and reads them aloud.</li>
                  <li>Click "Read Aloud" on any response to replay.</li>
                  <li>Tap the microphone icon to speak—your question sends automatically.</li>
                  <li>Ask for hints or examples whenever you need them.</li>
                </ul>
              </div>

              <div className="w-full mt-4">
                <GradeSelector
                  selectedGrade={selectedGrade}
                  onSelectGrade={handleGradeChange}
                  compact
                  className="w-full justify-center"
                />
              </div>
            </div>

            <div className="lg:col-span-8 flex flex-col h-[calc(100dvh-132px)] sm:h-[calc(100dvh-160px)] lg:h-[calc(100vh-180px)] lg:min-h-[580px] lg:max-h-[780px] min-h-[420px]">
              {/* Mobile compact grade bar */}
              <div className="lg:hidden flex items-center justify-between gap-2 px-1 pb-2">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                  Level
                </span>
                <GradeSelector
                  selectedGrade={selectedGrade}
                  onSelectGrade={handleGradeChange}
                  compact
                />
              </div>
              <div className="flex-1 min-h-0">
                <TutorChat
                  grade={selectedGrade}
                  subject={selectedSubject}
                  onSubjectChange={(s) => setSelectedSubject(s)}
                  robotState={robotState}
                  setRobotState={setRobotState}
                  isListening={isListening}
                  isSpeaking={isSpeaking}
                  voiceTranscript={voiceTranscript}
                  finalVoiceTrigger={finalVoiceTrigger}
                  onSpeakText={speakText}
                  onStopSpeaking={stopSpeaking}
                  voiceError={voiceError}
                  onStartListening={startListening}
                  onStopListening={stopListening}
                  soundEnabled={parentSettings.soundEffectsEnabled}
                  autoSpeakDefault={parentSettings.autoSpeakResponses}
                  pendingPrompt={pendingChatPrompt}
                  onPendingPromptConsumed={handlePendingPromptConsumed}
                  onChildMessageSent={handleChildMessageSent}
                  onRobotMessageComplete={handleRobotMessageComplete}
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: PRACTICE & PLAY */}
        {activeTab === 'quiz' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 flex-1 min-h-0 lg:min-h-[600px]">
            <div className="hidden lg:flex lg:col-span-4 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs flex-col items-center justify-between text-center order-2 lg:order-1">
              <div className="w-full">
                <div className="text-xs font-semibold text-slate-500 mb-2">
                  Athenyx Quiz Coach
                </div>
                <AthenyxRobot state={robotState} size="md" showStatusBadge />
              </div>

              <div className="w-full bg-slate-50 p-4 rounded-2xl border border-slate-100 text-left space-y-1.5 mt-4 text-xs">
                <div className="font-semibold text-slate-900">
                  Concept Mastery Mode
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Every correct response awards a star. If you answer incorrectly, Athenyx explains the concept so you can try again.
                </p>
              </div>

              <div className="w-full mt-4">
                <GradeSelector
                  selectedGrade={selectedGrade}
                  onSelectGrade={handleGradeChange}
                  compact
                  className="w-full justify-center"
                />
              </div>
            </div>

            <div className="lg:col-span-8 flex flex-col order-1 lg:order-2 gap-2.5">
              {/* Mobile compact grade bar */}
              <div className="lg:hidden flex items-center justify-between gap-2 px-1">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                  Level
                </span>
                <GradeSelector
                  selectedGrade={selectedGrade}
                  onSelectGrade={handleGradeChange}
                  compact
                />
              </div>
              <InteractiveQuiz
                grade={selectedGrade}
                subject={selectedSubject}
                onSubjectChange={(s) => setSelectedSubject(s)}
                setRobotState={setRobotState}
                onEarnStar={() => {}}
                soundEnabled={parentSettings.soundEffectsEnabled}
                onAskTutorAboutQuestion={(questionText) => {
                  launchChatWithPrompt(questionText);
                }}
                onQuizAnswer={handleQuizAnswer}
                onQuizComplete={handleQuizComplete}
              />
            </div>
          </div>
        )}

        {/* TAB 4: PROGRESS */}
        {activeTab === 'progress' && (
          <div className="animate-fade-in space-y-6">
            <ProgressOverview
              progress={progress}
              grade={selectedGrade}
              onSelectTopicToPractice={(subj) => {
                setSelectedSubject(subj as SubjectId);
                handleTabChange('quiz');
              }}
            />
          </div>
        )}
      </main>

      {/* Curriculum Modal */}
      <CurriculumTopicModal
        isOpen={Boolean(selectedTopicSubject)}
        onClose={() => setSelectedTopicSubject(null)}
        subject={selectedTopicSubject}
        grade={selectedGrade}
        onStartChatWithPrompt={(prompt) => launchChatWithPrompt(prompt)}
        onStartPractice={() => {
          setSelectedTopicSubject(null);
          handleTabChange('quiz');
        }}
      />

      {/* Student Account / Link Code Modal */}
      {userProfile && (
        <StudentAccountModal
          isOpen={isAccountModalOpen}
          onClose={() => setIsAccountModalOpen(false)}
          profile={userProfile}
          onSignOut={handleSignOut}
        />
      )}

      {/* Parent Settings Modal */}
      <ParentSettingsModal
        isOpen={isParentModalOpen}
        onClose={() => setIsParentModalOpen(false)}
        settings={parentSettings}
        onUpdateSettings={handleUpdateParentSettings}
        onClearAllData={handleClearAllData}
      />

      {/* Mobile Fixed Bottom Navigation */}
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 pt-1.5 pb-safe grid grid-cols-4 items-center"
      >
        <button
          type="button"
          onClick={() => handleTabChange('home')}
          className={`flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors ${
            activeTab === 'home' ? 'text-indigo-600 font-bold' : 'text-slate-500'
          }`}
        >
          <Home className="w-5 h-5" />
          <span className="text-[10px] mt-0.5 leading-none">Home</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('chat')}
          className={`flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors ${
            activeTab === 'chat' ? 'text-indigo-600 font-bold' : 'text-slate-500'
          }`}
        >
          <MessageSquare className="w-5 h-5" />
          <span className="text-[10px] mt-0.5 leading-none">Tutor</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('quiz')}
          className={`flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors ${
            activeTab === 'quiz' ? 'text-indigo-600 font-bold' : 'text-slate-500'
          }`}
        >
          <Trophy className="w-5 h-5" />
          <span className="text-[10px] mt-0.5 leading-none">Practice</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabChange('progress')}
          className={`flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors ${
            activeTab === 'progress' ? 'text-indigo-600 font-bold' : 'text-slate-500'
          }`}
        >
          <BarChart3 className="w-5 h-5" />
          <span className="text-[10px] mt-0.5 leading-none">Progress</span>
        </button>
      </nav>

      {/* Clean Footer (desktop) */}
      <footer className="hidden md:block mt-auto py-6 border-t border-slate-200/80 bg-white text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>Athenyx Tutor · Learn Anything. One Question at a Time.</span>
          <span className="text-slate-400">Child-safe learning · Live student, teacher & parent sync</span>
        </div>
      </footer>
    </div>
  );
}
