import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  GuardianNote,
  LinkedStudentIndex,
  StudentActivity,
  StudentWorkspace,
  TutorTranscriptMessage,
  UserProfile,
} from '../../types';
import {
  linkStudentByCode,
  normalizeLinkCode,
  sendGuardianNote,
  unlinkStudentFromWatcher,
  updateStudentDailyGoal,
} from '../../lib/activitySync';
import {
  demoGetLinkedStudents,
  demoGetStudentActivities,
  demoGetStudentMessages,
  demoGetStudentNotes,
  demoGetStudentWorkspace,
  demoIsWatcherAuthorized,
  demoLinkStudentByCode,
  demoSendNote,
  demoUnlinkStudent,
  demoUpdateStudentWorkspace,
  isDemoUid,
  subscribeDemoStore,
} from '../../lib/demoStore';
import { SUBJECTS } from '../../lib/curriculum';
import {
  UserPlus,
  LogOut,
  Trash2,
  Send,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Clock,
  BookOpen,
  MessageSquare,
  Activity,
  Target,
} from 'lucide-react';

interface WatcherDashboardProps {
  profile: UserProfile;
  onSignOut: () => Promise<void>;
}

function formatTime(ts: any): string {
  if (!ts) return 'Just now';
  const date = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
  if (Number.isNaN(date.getTime())) return 'Just now';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getSubjectTitle(subjectId: string): string {
  return SUBJECTS.find((s) => s.id === subjectId)?.title || subjectId;
}

export const WatcherDashboard: React.FC<WatcherDashboardProps> = ({
  profile,
  onSignOut,
}) => {
  const [linkedStudents, setLinkedStudents] = useState<LinkedStudentIndex[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedStudentUid, setSelectedStudentUid] = useState<string | null>(null);

  const [codeInput, setCodeInput] = useState('');
  const [linkStatus, setLinkStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isLinking, setIsLinking] = useState(false);

  const [workspace, setWorkspace] = useState<StudentWorkspace | null>(null);
  const [activities, setActivities] = useState<StudentActivity[]>([]);
  const [messages, setMessages] = useState<TutorTranscriptMessage[]>([]);
  const [notes, setNotes] = useState<GuardianNote[]>([]);
  const [accessDenied, setAccessDenied] = useState(false);

  const [detailTab, setDetailTab] = useState<'activity' | 'transcript' | 'notes'>('activity');
  const [noteInput, setNoteInput] = useState('');
  const [sendingNote, setSendingNote] = useState(false);
  const [goalDraft, setGoalDraft] = useState(15);
  const [savingGoal, setSavingGoal] = useState(false);
  const [goalSavedMsg, setGoalSavedMsg] = useState<string | null>(null);

  const isDemo = isDemoUid(profile.uid);
  const goalSyncedRef = React.useRef<string | null>(null);

  // Subscribe to watcher's linkedStudents index
  useEffect(() => {
    if (isDemo) {
      const refresh = () => {
        const items = demoGetLinkedStudents(profile.uid);
        setLinkedStudents(items);
        setLoadingList(false);
        setSelectedStudentUid((prev) => {
          if (prev && items.some((s) => s.studentUid === prev)) return prev;
          return items[0]?.studentUid || null;
        });
      };
      refresh();
      return subscribeDemoStore(refresh);
    }

    const q = query(
      collection(db, 'users', profile.uid, 'linkedStudents'),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: LinkedStudentIndex[] = snap.docs.map((d) => d.data() as LinkedStudentIndex);
        setLinkedStudents(items);
        setLoadingList(false);
        setSelectedStudentUid((prev) => {
          if (prev && items.some((s) => s.studentUid === prev)) return prev;
          return items[0]?.studentUid || null;
        });
      },
      (err) => {
        console.error('Error loading linked students:', err);
        setLoadingList(false);
      }
    );
    return unsub;
  }, [profile.uid, isDemo]);

  // Subscribe live to the selected student's workspace, activities, transcript, and notes
  useEffect(() => {
    setWorkspace(null);
    setActivities([]);
    setMessages([]);
    setNotes([]);
    setAccessDenied(false);
    goalSyncedRef.current = null;

    if (!selectedStudentUid) return;

    if (isDemo) {
      const refresh = () => {
        if (!demoIsWatcherAuthorized(selectedStudentUid, profile.uid)) {
          setAccessDenied(true);
          setWorkspace(null);
          setActivities([]);
          setMessages([]);
          setNotes([]);
          return;
        }
        setAccessDenied(false);
        const ws = demoGetStudentWorkspace(selectedStudentUid);
        setWorkspace(ws);
        if (ws && goalSyncedRef.current !== selectedStudentUid) {
          setGoalDraft(ws.dailyGoalMinutes || 15);
          goalSyncedRef.current = selectedStudentUid;
        }
        setActivities(demoGetStudentActivities(selectedStudentUid));
        setMessages(demoGetStudentMessages(selectedStudentUid));
        setNotes(demoGetStudentNotes(selectedStudentUid));
      };
      refresh();
      return subscribeDemoStore(refresh);
    }

    const unsubWorkspace = onSnapshot(
      doc(db, 'students', selectedStudentUid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as StudentWorkspace;
          setWorkspace(data);
          if (goalSyncedRef.current !== selectedStudentUid) {
            setGoalDraft(data.dailyGoalMinutes || 15);
            goalSyncedRef.current = selectedStudentUid;
          }
          setAccessDenied(false);
        } else {
          setWorkspace(null);
        }
      },
      (err) => {
        console.warn('Workspace access denied or error:', err?.message);
        setAccessDenied(true);
      }
    );

    const unsubActivities = onSnapshot(
      query(
        collection(db, 'students', selectedStudentUid, 'activities'),
        orderBy('createdAt', 'desc'),
        limit(40)
      ),
      (snap) => {
        setActivities(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as StudentActivity) }))
        );
      },
      () => {
        setAccessDenied(true);
      }
    );

    const unsubMessages = onSnapshot(
      query(
        collection(db, 'students', selectedStudentUid, 'messages'),
        orderBy('createdAt', 'desc'),
        limit(60)
      ),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as TutorTranscriptMessage),
        }));
        setMessages(list.reverse());
      },
      () => {
        setAccessDenied(true);
      }
    );

    const unsubNotes = onSnapshot(
      query(
        collection(db, 'students', selectedStudentUid, 'notes'),
        orderBy('createdAt', 'desc'),
        limit(20)
      ),
      (snap) => {
        setNotes(snap.docs.map((d) => ({ id: d.id, ...(d.data() as GuardianNote) })));
      },
      () => {
        setAccessDenied(true);
      }
    );

    return () => {
      unsubWorkspace();
      unsubActivities();
      unsubMessages();
      unsubNotes();
    };
  }, [selectedStudentUid, isDemo, profile.uid]);

  const handleLinkStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkStatus(null);
    setIsLinking(true);
    try {
      const res = isDemo
        ? demoLinkStudentByCode(profile, codeInput)
        : await linkStudentByCode(profile, codeInput);
      if (res.ok === true) {
        setCodeInput('');
        setSelectedStudentUid(res.studentUid);
        setLinkStatus({
          type: 'ok',
          text: `Linked ${res.displayName}. You can now follow their learning live.`,
        });
      } else {
        setLinkStatus({ type: 'err', text: res.error });
      }
    } finally {
      setIsLinking(false);
    }
  };

  const handleUnlink = async (studentUid: string) => {
    if (isDemo) {
      demoUnlinkStudent(profile.uid, studentUid);
    } else {
      await unlinkStudentFromWatcher(profile.uid, studentUid);
    }
    if (selectedStudentUid === studentUid) {
      setSelectedStudentUid(null);
    }
  };

  const handleSendNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentUid || !noteInput.trim()) return;
    setSendingNote(true);
    try {
      if (isDemo) {
        demoSendNote(selectedStudentUid, profile, noteInput);
      } else {
        await sendGuardianNote(selectedStudentUid, profile, noteInput);
      }
      setNoteInput('');
    } finally {
      setSendingNote(false);
    }
  };

  const handleSaveGoal = async () => {
    if (!selectedStudentUid) return;
    setSavingGoal(true);
    setGoalSavedMsg(null);
    try {
      if (isDemo) {
        demoUpdateStudentWorkspace(selectedStudentUid, { dailyGoalMinutes: goalDraft });
      } else {
        await updateStudentDailyGoal(selectedStudentUid, goalDraft);
      }
      setGoalSavedMsg('Daily target updated for this student.');
      setTimeout(() => setGoalSavedMsg(null), 3000);
    } finally {
      setSavingGoal(false);
    }
  };

  const roleHeading = profile.role === 'teacher' ? 'Teacher Portal' : 'Parent Portal';
  const accuracy =
    workspace && workspace.questionsAnswered > 0
      ? Math.round((workspace.correctAnswers / workspace.questionsAnswered) * 100)
      : 0;

  return (
    <div className="min-h-screen flex flex-col bg-[#f8fafc] text-slate-800">
      {/* Top Bar (3-zone contract) */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4 md:gap-8">
          <div className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Athenyx Tutor
          </div>

          <div className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-500">
            <span className="text-slate-900 font-semibold whitespace-nowrap shrink-0">
              {roleHeading}
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap shrink-0">{profile.displayName}</span>
            {profile.label && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate max-w-[180px]">{profile.label}</span>
              </>
            )}
            {isDemo && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-indigo-600 whitespace-nowrap shrink-0">
                  Demo Workspace · Syncs live across tabs
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 min-h-[38px] sm:min-h-0 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {/* Mobile role context strip */}
      <div className="md:hidden px-4 py-2 bg-white border-b border-slate-200/70 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
        <span className="font-semibold text-slate-900">{roleHeading}</span>
        <span aria-hidden="true">·</span>
        <span>{profile.displayName}</span>
        {isDemo && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-indigo-600 font-medium">Demo (live sync)</span>
          </>
        )}
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 md:p-8 pb-safe grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        {/* Left Sidebar: Link Student & Student Roster */}
        <aside className="lg:col-span-4 space-y-4 sm:space-y-6">
          <section className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">Link a Student</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Ask the student for their 6-character code from their Student Account panel to view their live learning activity.
                {isDemo && (
                  <span className="block mt-1 font-mono text-indigo-600 tabular-nums">
                    Demo student code: ATH202
                  </span>
                )}
              </p>
            </div>

            <form onSubmit={handleLinkStudent} className="flex items-center gap-2">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(normalizeLinkCode(e.target.value))}
                placeholder="e.g. K9M4R2"
                maxLength={6}
                className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none text-base sm:text-sm font-mono tracking-widest uppercase text-slate-900"
              />
              <button
                type="submit"
                disabled={isLinking || codeInput.length !== 6}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Link</span>
              </button>
            </form>

            {linkStatus && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs border flex items-start gap-2 ${
                  linkStatus.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {linkStatus.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                )}
                <span>{linkStatus.text}</span>
              </div>
            )}
          </section>

          <section className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {profile.role === 'teacher' ? 'Linked Students' : 'Your Children'}
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {linkedStudents.length}
              </span>
            </div>

            {loadingList ? (
              <div className="space-y-2.5">
                <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
              </div>
            ) : linkedStudents.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 leading-relaxed">
                No students linked yet. Enter a student’s 6-character code above to start following their sessions live.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {linkedStudents.map((stu) => {
                  const active = stu.studentUid === selectedStudentUid;
                  return (
                    <div
                      key={stu.studentUid}
                      className={`py-2.5 flex items-center justify-between gap-2 ${
                        active ? 'text-indigo-700' : 'text-slate-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedStudentUid(stu.studentUid)}
                        className="flex-1 min-w-0 text-left px-3 py-2.5 min-h-[48px] rounded-xl transition-colors hover:bg-slate-50"
                        style={active ? { backgroundColor: '#eef2ff' } : undefined}
                      >
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {stu.displayName}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums truncate">
                          Grade {stu.grade} · Code {stu.linkCode}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleUnlink(stu.studentUid)}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-rose-600 rounded-lg transition-colors shrink-0"
                        title="Unlink student"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </aside>

        {/* Main Content: Live Student Monitoring */}
        <section className="lg:col-span-8 space-y-4 sm:space-y-6">
          {!selectedStudentUid ? (
            <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200 p-8 sm:p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                <BookOpen className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                Select or link a student to begin
              </h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                Once a student is linked, you’ll see what they’re currently working on, quiz accuracy, every AI tutor conversation, and send encouraging notes in real time.
              </p>
            </div>
          ) : accessDenied ? (
            <div className="bg-white rounded-2xl sm:rounded-3xl border border-amber-200 p-6 sm:p-8 space-y-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-slate-900">
                    Access to this student was removed
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    The student revoked this link or the account is no longer available. Ask for a fresh link code to reconnect.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleUnlink(selectedStudentUid)}
                className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Remove from list
              </button>
            </div>
          ) : !workspace ? (
            <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-4">
              <div className="h-6 w-48 bg-slate-100 rounded animate-pulse" />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-20 bg-slate-100 rounded-2xl animate-pulse" />
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* Student Header & Live Stats */}
              <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200 p-5 sm:p-8 space-y-5 sm:space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pb-4 sm:pb-5 border-b border-slate-100">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>Grade {workspace.grade}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Code {workspace.linkCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Active {formatTime(workspace.updatedAt)}</span>
                    </div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                      {workspace.displayName}
                    </h1>
                  </div>

                  <div className="text-xs text-slate-600 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span className="font-medium text-slate-900">
                      {workspace.currentActivity}
                    </span>
                  </div>
                </div>

                {/* Single-level KPI grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                  <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 border border-slate-200/70">
                    <div className="text-xs text-slate-500">Stars Earned</div>
                    <div className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-1">
                      {workspace.starsEarned}
                    </div>
                  </div>
                  <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 border border-slate-200/70">
                    <div className="text-xs text-slate-500">Quizzes Done</div>
                    <div className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-1">
                      {workspace.quizzesCompleted}
                    </div>
                  </div>
                  <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 border border-slate-200/70">
                    <div className="text-xs text-slate-500">Quiz Accuracy</div>
                    <div className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-1">
                      {accuracy}%
                    </div>
                  </div>
                  <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 border border-slate-200/70">
                    <div className="text-xs text-slate-500">Minutes Today</div>
                    <div className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-1">
                      {workspace.minutesSpentToday}/{workspace.dailyGoalMinutes}m
                    </div>
                  </div>
                </div>

                {/* Segmented Tabs (full width scrollable on mobile) */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-fit overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setDetailTab('activity')}
                    className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 min-h-[40px] sm:min-h-0 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      detailTab === 'activity'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5 shrink-0" />
                    <span className="sm:hidden">Activity</span>
                    <span className="hidden sm:inline">Live Activity</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('transcript')}
                    className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 min-h-[40px] sm:min-h-0 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      detailTab === 'transcript'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span className="sm:hidden">Transcript</span>
                    <span className="hidden sm:inline">Tutor Transcript</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('notes')}
                    className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 min-h-[40px] sm:min-h-0 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      detailTab === 'notes'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Target className="w-3.5 h-3.5 shrink-0" />
                    <span className="sm:hidden">Goals</span>
                    <span className="hidden sm:inline">Notes & Goals</span>
                  </button>
                </div>
              </div>

              {/* Tab Content */}
              {detailTab === 'activity' && (
                <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200 p-5 sm:p-8 space-y-4">
                  <h2 className="text-base font-bold text-slate-900">
                    Recent Learning Activity
                  </h2>
                  {activities.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6">
                      No activity logged yet. As {workspace.displayName} chats with Athenyx, explores subjects, or takes quizzes, every event will appear here automatically.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {activities.map((item) => (
                        <div key={item.id} className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-1.5 sm:gap-4">
                          <div className="space-y-1 min-w-0">
                            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span>{getSubjectTitle(item.subject)}</span>
                              <span aria-hidden="true">·</span>
                              <span>Grade {item.grade}</span>
                              {typeof item.isCorrect === 'boolean' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className={`inline-flex items-center gap-1 font-medium ${
                                      item.isCorrect ? 'text-emerald-700' : 'text-amber-700'
                                    }`}
                                  >
                                    {item.isCorrect ? (
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                    ) : (
                                      <XCircle className="w-3.5 h-3.5" />
                                    )}
                                    <span>{item.isCorrect ? 'Correct' : 'Needs Review'}</span>
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="text-sm font-semibold text-slate-900">
                              {item.title}
                            </div>
                            {item.detail && (
                              <p className="text-xs text-slate-600 leading-relaxed break-words">
                                {item.detail}
                              </p>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                            {formatTime(item.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {detailTab === 'transcript' && (
                <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200 p-5 sm:p-8 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-slate-900">
                      AI Tutor Conversation Log
                    </h2>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {messages.length} msgs
                    </span>
                  </div>

                  {messages.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6">
                      No AI tutor messages yet. When {workspace.displayName} asks Athenyx a question, the full Q&A will appear here live.
                    </p>
                  ) : (
                    <div className="space-y-4 max-h-[520px] overflow-y-auto pr-1">
                      {messages.map((msg) => {
                        const isChild = msg.sender === 'child';
                        return (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${isChild ? 'items-end' : 'items-start'}`}
                          >
                            <div className="text-[11px] text-slate-400 mb-1 flex flex-wrap items-center gap-x-1.5">
                              <span>
                                {isChild ? workspace.displayName : 'Athenyx Tutor'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{getSubjectTitle(msg.subject)}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{formatTime(msg.createdAt)}</span>
                            </div>
                            <div
                              className={`max-w-[92%] sm:max-w-[85%] p-3.5 sm:p-4 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words ${
                                isChild
                                  ? 'bg-slate-900 text-white rounded-tr-sm'
                                  : 'bg-slate-50 text-slate-800 border border-slate-200 rounded-tl-sm'
                              }`}
                            >
                              {msg.text}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {detailTab === 'notes' && (
                <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200 p-5 sm:p-8 space-y-6 sm:space-y-8">
                  {/* Adjust Daily Goal */}
                  <div className="space-y-3 pb-6 border-b border-slate-100">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900 text-sm">
                        Daily Learning Goal
                      </span>
                      <span className="font-semibold text-indigo-700 tabular-nums whitespace-nowrap">
                        {goalDraft} min / day
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={60}
                      step={5}
                      value={goalDraft}
                      onChange={(e) => setGoalDraft(Number(e.target.value))}
                      className="w-full accent-indigo-600 h-2"
                    />
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <span className="text-xs text-slate-500">
                        {goalSavedMsg || 'Updates the student dashboard right away.'}
                      </span>
                      <button
                        type="button"
                        disabled={savingGoal}
                        onClick={handleSaveGoal}
                        className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {savingGoal ? 'Saving...' : 'Save Goal'}
                      </button>
                    </div>
                  </div>

                  {/* Send Note */}
                  <div className="space-y-4">
                    <h2 className="text-sm font-bold text-slate-900">
                      Send an Encouraging Note or Study Prompt
                    </h2>
                    <form onSubmit={handleSendNote} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        type="text"
                        maxLength={500}
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        placeholder={`Write a message for ${workspace.displayName}...`}
                        className="flex-1 min-w-0 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none text-base sm:text-sm text-slate-900"
                      />
                      <button
                        type="submit"
                        disabled={sendingNote || !noteInput.trim()}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send Note</span>
                      </button>
                    </form>

                    {notes.length === 0 ? (
                      <p className="text-xs text-slate-500 pt-2">
                        No notes sent yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 pt-2">
                        {notes.map((n) => (
                          <div key={n.id} className="py-3 space-y-1">
                            <div className="text-xs text-slate-500 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                              <span>
                                {n.authorName} ·{' '}
                                {n.authorRole === 'teacher' ? 'Teacher' : 'Parent'}
                              </span>
                              <span className="tabular-nums">
                                {n.isRead ? 'Read' : 'Unread'} · {formatTime(n.createdAt)}
                              </span>
                            </div>
                            <p className="text-sm text-slate-800 break-words">{n.text}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </main>
    </div>
  );
};
