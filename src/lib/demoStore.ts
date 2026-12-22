import {
  ActivityType,
  GradeLevel,
  GuardianNote,
  LinkedStudentIndex,
  StudentActivity,
  StudentWatcher,
  StudentWorkspace,
  SubjectId,
  TutorTranscriptMessage,
  UserProfile,
  UserRole,
} from '../types';
import { generateLinkCode, normalizeLinkCode } from './activitySync';

const DEMO_STORE_KEY = 'athenyx_demo_store_v1';
const DEMO_SESSION_KEY = 'athenyx_demo_active_uid_v1';
const DEMO_CHANNEL_NAME = 'athenyx_demo_sync_v1';

interface DemoAccountRecord extends UserProfile {
  passwordHash: string;
  isDemo: true;
}

interface DemoDatabase {
  users: Record<string, DemoAccountRecord>;
  linkCodes: Record<string, { code: string; studentUid: string; studentDisplayName: string; grade: GradeLevel }>;
  students: Record<string, StudentWorkspace>;
  watchers: Record<string, Record<string, StudentWatcher>>; // studentUid -> watcherUid -> doc
  linkedStudents: Record<string, Record<string, LinkedStudentIndex>>; // watcherUid -> studentUid -> doc
  activities: Record<string, StudentActivity[]>; // studentUid -> list (newest first)
  messages: Record<string, TutorTranscriptMessage[]>; // studentUid -> list (oldest first)
  notes: Record<string, GuardianNote[]>; // studentUid -> list (newest first)
}

export interface DemoCredentialHint {
  role: UserRole;
  displayName: string;
  email: string;
  password: string;
  detail: string;
  linkCode?: string;
}

export const DEMO_CREDENTIALS: DemoCredentialHint[] = [
  {
    role: 'student',
    displayName: 'Maya',
    email: 'maya.student@athenyx.demo',
    password: 'student123',
    detail: 'Grade 2 · Link Code ATH202',
    linkCode: 'ATH202',
  },
  {
    role: 'teacher',
    displayName: 'Ms. Patel',
    email: 'patel.teacher@athenyx.demo',
    password: 'teacher123',
    detail: 'Grade 2 Science · Tracks Maya',
  },
  {
    role: 'parent',
    displayName: 'Priya',
    email: 'priya.parent@athenyx.demo',
    password: 'parent123',
    detail: 'Mom · Tracks Maya',
  },
];

// Lightweight non-cryptographic hash for local demo credentials only
function hashLocalPassword(input: string): string {
  let h = 2166136261;
  const s = `athenyx_demo:${input}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function getTodayDateString(): string {
  return new Date().toISOString().split('T')[0];
}

function createInitialSeedDatabase(): DemoDatabase {
  const now = Date.now();
  const studentUid = 'demo-student-maya';
  const teacherUid = 'demo-teacher-patel';
  const parentUid = 'demo-parent-priya';
  const linkCode = 'ATH202';

  return {
    users: {
      [studentUid]: {
        uid: studentUid,
        role: 'student',
        displayName: 'Maya',
        email: 'maya.student@athenyx.demo',
        grade: 2,
        linkCode,
        passwordHash: hashLocalPassword('student123'),
        isDemo: true,
        createdAt: now - 86400000 * 3,
        updatedAt: now - 1000 * 60 * 5,
      },
      [teacherUid]: {
        uid: teacherUid,
        role: 'teacher',
        displayName: 'Ms. Patel',
        email: 'patel.teacher@athenyx.demo',
        label: 'Grade 2 Science',
        passwordHash: hashLocalPassword('teacher123'),
        isDemo: true,
        createdAt: now - 86400000 * 3,
        updatedAt: now - 1000 * 60 * 20,
      },
      [parentUid]: {
        uid: parentUid,
        role: 'parent',
        displayName: 'Priya',
        email: 'priya.parent@athenyx.demo',
        label: 'Mom',
        passwordHash: hashLocalPassword('parent123'),
        isDemo: true,
        createdAt: now - 86400000 * 3,
        updatedAt: now - 1000 * 60 * 15,
      },
    },
    linkCodes: {
      [linkCode]: {
        code: linkCode,
        studentUid,
        studentDisplayName: 'Maya',
        grade: 2,
      },
    },
    students: {
      [studentUid]: {
        studentUid,
        displayName: 'Maya',
        grade: 2,
        linkCode,
        starsEarned: 14,
        quizzesCompleted: 3,
        questionsAnswered: 9,
        correctAnswers: 8,
        minutesSpentToday: 12,
        dailyGoalMinutes: 20,
        lastActiveDate: getTodayDateString(),
        currentActivity: 'AI Tutor · Science',
        masteredTopics: ['Plant Roots', 'Addition Bonds', 'Animal Habitats'],
        needsPractice: ['Multiplication Tables'],
        createdAt: now - 86400000 * 3,
        updatedAt: now - 1000 * 60 * 4,
      },
    },
    watchers: {
      [studentUid]: {
        [teacherUid]: {
          studentUid,
          watcherUid: teacherUid,
          watcherName: 'Ms. Patel',
          role: 'teacher',
          linkCode,
          label: 'Grade 2 Science',
          createdAt: now - 86400000 * 2,
        },
        [parentUid]: {
          studentUid,
          watcherUid: parentUid,
          watcherName: 'Priya',
          role: 'parent',
          linkCode,
          label: 'Mom',
          createdAt: now - 86400000 * 2,
        },
      },
    },
    linkedStudents: {
      [teacherUid]: {
        [studentUid]: {
          studentUid,
          displayName: 'Maya',
          grade: 2,
          linkCode,
          linkedAt: now - 86400000 * 2,
        },
      },
      [parentUid]: {
        [studentUid]: {
          studentUid,
          displayName: 'Maya',
          grade: 2,
          linkCode,
          linkedAt: now - 86400000 * 2,
        },
      },
    },
    activities: {
      [studentUid]: [
        {
          id: 'seed-act-1',
          studentUid,
          type: 'chat_question',
          subject: 'science',
          grade: 2,
          title: 'Asked Athenyx (Science)',
          detail: 'Why is the sky blue?',
          createdAt: now - 1000 * 60 * 6,
        },
        {
          id: 'seed-act-2',
          studentUid,
          type: 'quiz_complete',
          subject: 'math',
          grade: 2,
          title: 'Completed Math Quiz',
          detail: 'Scored 3 out of 3.',
          score: 3,
          total: 3,
          createdAt: now - 1000 * 60 * 18,
        },
        {
          id: 'seed-act-3',
          studentUid,
          type: 'quiz_answer',
          subject: 'math',
          grade: 2,
          title: 'Answered correctly: Addition Bonds',
          detail: 'What is 8 + 7?',
          isCorrect: true,
          createdAt: now - 1000 * 60 * 20,
        },
        {
          id: 'seed-act-4',
          studentUid,
          type: 'quiz_answer',
          subject: 'math',
          grade: 2,
          title: 'Tried question: Multiplication Tables',
          detail: 'What is 4 × 3?',
          isCorrect: false,
          createdAt: now - 1000 * 60 * 28,
        },
        {
          id: 'seed-act-5',
          studentUid,
          type: 'subject_explore',
          subject: 'evs',
          grade: 2,
          title: 'Explored Nature & EVS',
          detail: 'Opened Grade 2 Nature & EVS topics.',
          createdAt: now - 1000 * 60 * 42,
        },
      ],
    },
    messages: {
      [studentUid]: [
        {
          id: 'seed-msg-1',
          studentUid,
          sender: 'child',
          text: 'Why is the sky blue?',
          subject: 'science',
          grade: 2,
          createdAt: now - 1000 * 60 * 6,
        },
        {
          id: 'seed-msg-2',
          studentUid,
          sender: 'robot',
          text: 'Sunlight looks white, but it actually holds every color of the rainbow! Blue light travels in short, tiny waves that bounce all around in our air, spreading blue across the sky.\n\nCan you think of another color the sky turns at sunset?',
          subject: 'science',
          grade: 2,
          createdAt: now - 1000 * 60 * 5,
        },
        {
          id: 'seed-msg-3',
          studentUid,
          sender: 'child',
          text: 'Can you help me understand 4 times 3?',
          subject: 'math',
          grade: 2,
          createdAt: now - 1000 * 60 * 14,
        },
        {
          id: 'seed-msg-4',
          studentUid,
          sender: 'robot',
          text: 'Of course! 4 × 3 means 4 equal groups with 3 apples in each group: 3 + 3 + 3 + 3 = 12 apples.\n\nWhat do you think 2 × 3 would be?',
          subject: 'math',
          grade: 2,
          createdAt: now - 1000 * 60 * 13,
        },
      ],
    },
    notes: {
      [studentUid]: [
        {
          id: 'seed-note-1',
          studentUid,
          authorUid: teacherUid,
          authorName: 'Ms. Patel',
          authorRole: 'teacher',
          text: 'Great work on your Addition Bonds quiz today! Try one multiplication warm-up before tomorrow.',
          isRead: false,
          createdAt: now - 1000 * 60 * 10,
        },
        {
          id: 'seed-note-2',
          studentUid,
          authorUid: parentUid,
          authorName: 'Priya',
          authorRole: 'parent',
          text: 'So proud of your curiosity about the sky! Finish your 20 minutes today and we can read together.',
          isRead: true,
          createdAt: now - 1000 * 60 * 60 * 3,
        },
      ],
    },
  };
}

let channel: BroadcastChannel | null = null;
const localListeners = new Set<() => void>();

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    channel = new BroadcastChannel(DEMO_CHANNEL_NAME);
    channel.onmessage = () => {
      localListeners.forEach((fn) => fn());
    };
  }
  return channel;
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === DEMO_STORE_KEY) {
      localListeners.forEach((fn) => fn());
    }
  });
}

function notifyDemoChange() {
  localListeners.forEach((fn) => fn());
  try {
    getChannel()?.postMessage({ type: 'updated', at: Date.now() });
  } catch {
    // ignore broadcast issues
  }
}

export function subscribeDemoStore(listener: () => void): () => void {
  getChannel();
  localListeners.add(listener);
  return () => {
    localListeners.delete(listener);
  };
}

function loadDb(): DemoDatabase {
  if (typeof window === 'undefined') return createInitialSeedDatabase();
  try {
    const raw = localStorage.getItem(DEMO_STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoDatabase;
      if (parsed && parsed.users && parsed.students) return parsed;
    }
  } catch {
    // re-seed if corrupted
  }
  const seeded = createInitialSeedDatabase();
  localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(seeded));
  return seeded;
}

function saveDb(db: DemoDatabase): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(db));
  notifyDemoChange();
}

export function isDemoUid(uid: string | null | undefined): boolean {
  return Boolean(uid && uid.startsWith('demo-'));
}

export function getActiveDemoProfile(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  const uid = localStorage.getItem(DEMO_SESSION_KEY);
  if (!uid) return null;
  const db = loadDb();
  const rec = db.users[uid];
  if (!rec) return null;
  const { passwordHash: _omit, isDemo: _omit2, ...profile } = rec;
  return profile;
}

export function clearActiveDemoSession(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(DEMO_SESSION_KEY);
}

export function demoSignInWithCredentials(params: {
  email: string;
  password: string;
  expectedRole?: UserRole;
}): { ok: true; profile: UserProfile } | { ok: false; error: string } {
  const email = params.email.trim().toLowerCase();
  const password = params.password;
  if (!email || !password) {
    return { ok: false, error: 'Please enter both email and password.' };
  }

  const db = loadDb();
  const found = Object.values(db.users).find(
    (u) => u.email.toLowerCase() === email
  );
  if (!found) {
    return { ok: false, error: 'No account found with that email. Register first or use a demo account below.' };
  }
  if (found.passwordHash !== hashLocalPassword(password)) {
    return { ok: false, error: 'Incorrect password. Please try again.' };
  }
  if (params.expectedRole && found.role !== params.expectedRole) {
    return {
      ok: false,
      error: `That account is registered as a ${found.role}. Switch to the ${
        found.role.charAt(0).toUpperCase() + found.role.slice(1)
      } role tab to sign in.`,
    };
  }

  if (typeof window !== 'undefined') {
    localStorage.setItem(DEMO_SESSION_KEY, found.uid);
  }
  const { passwordHash: _omit, isDemo: _omit2, ...profile } = found;
  return { ok: true, profile };
}

export function demoRegisterAccount(params: {
  role: UserRole;
  displayName: string;
  email: string;
  password: string;
  grade?: GradeLevel;
  label?: string;
}): { ok: true; profile: UserProfile } | { ok: false; error: string } {
  const email = params.email.trim().toLowerCase();
  const displayName = params.displayName.trim().slice(0, 80);
  const password = params.password;

  if (!displayName) return { ok: false, error: 'Please enter a name.' };
  if (!email || !email.includes('@')) return { ok: false, error: 'Please enter a valid email address.' };
  if (!password || password.length < 4) {
    return { ok: false, error: 'Password must be at least 4 characters.' };
  }

  const db = loadDb();
  const exists = Object.values(db.users).some(
    (u) => u.email.toLowerCase() === email
  );
  if (exists) {
    return { ok: false, error: 'An account with this email already exists. Please sign in instead.' };
  }

  const now = Date.now();
  const uid = `demo-${params.role}-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const passwordHash = hashLocalPassword(password);

  if (params.role === 'student') {
    const grade = (params.grade && params.grade >= 1 && params.grade <= 5 ? params.grade : 2) as GradeLevel;
    let code = generateLinkCode();
    while (db.linkCodes[code]) {
      code = generateLinkCode();
    }

    const userRec: DemoAccountRecord = {
      uid,
      role: 'student',
      displayName,
      email,
      grade,
      linkCode: code,
      passwordHash,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    };

    db.users[uid] = userRec;
    db.linkCodes[code] = { code, studentUid: uid, studentDisplayName: displayName, grade };
    db.students[uid] = {
      studentUid: uid,
      displayName,
      grade,
      linkCode: code,
      starsEarned: 0,
      quizzesCompleted: 0,
      questionsAnswered: 0,
      correctAnswers: 0,
      minutesSpentToday: 0,
      dailyGoalMinutes: 15,
      lastActiveDate: getTodayDateString(),
      currentActivity: 'Exploring Dashboard',
      masteredTopics: [],
      needsPractice: [],
      createdAt: now,
      updatedAt: now,
    };
    db.watchers[uid] = {};
    db.activities[uid] = [];
    db.messages[uid] = [];
    db.notes[uid] = [];
    saveDb(db);
    if (typeof window !== 'undefined') {
      localStorage.setItem(DEMO_SESSION_KEY, uid);
    }
    const { passwordHash: _o, isDemo: _o2, ...profile } = userRec;
    return { ok: true, profile };
  }

  const label = params.label?.trim().slice(0, 60) || undefined;
  const userRec: DemoAccountRecord = {
    uid,
    role: params.role,
    displayName,
    email,
    ...(label ? { label } : {}),
    passwordHash,
    isDemo: true,
    createdAt: now,
    updatedAt: now,
  };
  db.users[uid] = userRec;
  db.linkedStudents[uid] = {};
  saveDb(db);
  if (typeof window !== 'undefined') {
    localStorage.setItem(DEMO_SESSION_KEY, uid);
  }
  const { passwordHash: _o, isDemo: _o2, ...profile } = userRec;
  return { ok: true, profile };
}

export function demoGetLinkedStudents(watcherUid: string): LinkedStudentIndex[] {
  const db = loadDb();
  return Object.values(db.linkedStudents[watcherUid] || {});
}

export function demoGetStudentWorkspace(studentUid: string): StudentWorkspace | null {
  const db = loadDb();
  return db.students[studentUid] || null;
}

export function demoGetStudentActivities(studentUid: string): StudentActivity[] {
  const db = loadDb();
  return (db.activities[studentUid] || []).slice(0, 40);
}

export function demoGetStudentMessages(studentUid: string): TutorTranscriptMessage[] {
  const db = loadDb();
  return (db.messages[studentUid] || []).slice(-60);
}

export function demoGetStudentNotes(studentUid: string): GuardianNote[] {
  const db = loadDb();
  return (db.notes[studentUid] || []).slice(0, 20);
}

export function demoGetStudentWatchers(studentUid: string): StudentWatcher[] {
  const db = loadDb();
  return Object.values(db.watchers[studentUid] || {});
}

export function demoIsWatcherAuthorized(studentUid: string, watcherUid: string): boolean {
  const db = loadDb();
  return Boolean(db.watchers[studentUid]?.[watcherUid]);
}

export function demoLinkStudentByCode(
  watcher: UserProfile,
  rawCode: string
): { ok: true; studentUid: string; displayName: string } | { ok: false; error: string } {
  const code = normalizeLinkCode(rawCode);
  if (code.length !== 6) {
    return { ok: false, error: 'Please enter a 6-character student link code.' };
  }
  if (watcher.role !== 'teacher' && watcher.role !== 'parent') {
    return { ok: false, error: 'Only teacher or parent accounts can link students.' };
  }

  const db = loadDb();
  const entry = db.linkCodes[code];
  if (!entry) {
    return { ok: false, error: 'No student found with that code. Try demo code ATH202 or a newly registered student code.' };
  }

  const now = Date.now();
  if (!db.watchers[entry.studentUid]) db.watchers[entry.studentUid] = {};
  if (!db.linkedStudents[watcher.uid]) db.linkedStudents[watcher.uid] = {};

  db.watchers[entry.studentUid][watcher.uid] = {
    studentUid: entry.studentUid,
    watcherUid: watcher.uid,
    watcherName: watcher.displayName,
    role: watcher.role,
    linkCode: code,
    ...(watcher.label ? { label: watcher.label } : {}),
    createdAt: now,
  };
  db.linkedStudents[watcher.uid][entry.studentUid] = {
    studentUid: entry.studentUid,
    displayName: entry.studentDisplayName,
    grade: entry.grade,
    linkCode: code,
    linkedAt: now,
  };

  saveDb(db);
  return { ok: true, studentUid: entry.studentUid, displayName: entry.studentDisplayName };
}

export function demoUnlinkStudent(watcherUid: string, studentUid: string): void {
  const db = loadDb();
  if (db.watchers[studentUid]) delete db.watchers[studentUid][watcherUid];
  if (db.linkedStudents[watcherUid]) delete db.linkedStudents[watcherUid][studentUid];
  saveDb(db);
}

export function demoRevokeWatcher(studentUid: string, watcherUid: string): void {
  const db = loadDb();
  if (db.watchers[studentUid]) delete db.watchers[studentUid][watcherUid];
  saveDb(db);
}

export function demoUpdateStudentWorkspace(
  studentUid: string,
  patch: Partial<StudentWorkspace>
): void {
  const db = loadDb();
  const current = db.students[studentUid];
  if (!current) return;
  const updated: StudentWorkspace = {
    ...current,
    ...patch,
    updatedAt: Date.now(),
  };
  db.students[studentUid] = updated;
  if (patch.grade !== undefined) {
    if (db.users[studentUid]) db.users[studentUid].grade = patch.grade;
    if (db.linkCodes[updated.linkCode]) db.linkCodes[updated.linkCode].grade = patch.grade;
  }
  if (patch.displayName !== undefined) {
    if (db.users[studentUid]) db.users[studentUid].displayName = patch.displayName;
    if (db.linkCodes[updated.linkCode]) db.linkCodes[updated.linkCode].studentDisplayName = patch.displayName;
  }
  saveDb(db);
}

export function demoLogActivity(
  studentUid: string,
  payload: {
    type: ActivityType;
    subject: SubjectId;
    grade: GradeLevel;
    title: string;
    detail: string;
    isCorrect?: boolean;
    score?: number;
    total?: number;
  }
): void {
  const db = loadDb();
  if (!db.activities[studentUid]) db.activities[studentUid] = [];
  db.activities[studentUid].unshift({
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    studentUid,
    ...payload,
    createdAt: Date.now(),
  });
  db.activities[studentUid] = db.activities[studentUid].slice(0, 60);
  saveDb(db);
}

export function demoSaveMessage(
  studentUid: string,
  payload: {
    sender: 'child' | 'robot';
    text: string;
    subject: SubjectId;
    grade: GradeLevel;
  }
): void {
  const db = loadDb();
  if (!db.messages[studentUid]) db.messages[studentUid] = [];
  db.messages[studentUid].push({
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    studentUid,
    ...payload,
    createdAt: Date.now(),
  });
  db.messages[studentUid] = db.messages[studentUid].slice(-80);
  saveDb(db);
}

export function demoSendNote(
  studentUid: string,
  author: UserProfile,
  rawText: string
): void {
  const text = rawText.trim().slice(0, 500);
  if (!text || (author.role !== 'teacher' && author.role !== 'parent')) return;
  const db = loadDb();
  if (!db.notes[studentUid]) db.notes[studentUid] = [];
  db.notes[studentUid].unshift({
    id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    studentUid,
    authorUid: author.uid,
    authorName: author.displayName,
    authorRole: author.role,
    text,
    isRead: false,
    createdAt: Date.now(),
  });
  db.notes[studentUid] = db.notes[studentUid].slice(0, 30);
  saveDb(db);
}

export function demoMarkNoteRead(studentUid: string, noteId: string): void {
  const db = loadDb();
  const list = db.notes[studentUid];
  if (!list) return;
  const target = list.find((n) => n.id === noteId);
  if (target) {
    target.isRead = true;
    saveDb(db);
  }
}

export function demoResetSeedData(): void {
  if (typeof window === 'undefined') return;
  const seeded = createInitialSeedDatabase();
  localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(seeded));
  notifyDemoChange();
}
