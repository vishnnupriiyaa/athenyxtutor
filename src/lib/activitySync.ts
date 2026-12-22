import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  addDoc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  ActivityType,
  GradeLevel,
  SubjectId,
  UserProfile,
  StudentWorkspace,
} from '../types';

const LINK_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateLinkCode(): string {
  const arr = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < 6; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(arr, (b) => LINK_CODE_CHARS[b % LINK_CODE_CHARS.length]).join('');
}

export function normalizeLinkCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function clampString(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function getTodayDateString(): string {
  return new Date().toISOString().split('T')[0];
}

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampStringList(items: string[], maxItems = 30, maxLen = 100): string[] {
  return items
    .filter((s) => typeof s === 'string' && s.trim().length > 0)
    .slice(0, maxItems)
    .map((s) => s.trim().slice(0, maxLen));
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createStudentAccount(params: {
  user: User;
  displayName: string;
  grade: GradeLevel;
}): Promise<UserProfile> {
  const { user, grade } = params;
  const displayName = clampString(params.displayName || user.displayName || 'Explorer', 80);
  const email = clampString(user.email || '', 160);

  let linkCode = generateLinkCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const existing = await getDoc(doc(db, 'linkCodes', linkCode));
      if (!existing.exists()) break;
      linkCode = generateLinkCode();
    } catch {
      break;
    }
  }

  const profileData: Record<string, any> = {
    uid: user.uid,
    role: 'student',
    displayName,
    email,
    grade: clampInt(grade, 1, 5),
    linkCode,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const linkCodeData = {
    code: linkCode,
    studentUid: user.uid,
    studentDisplayName: displayName,
    grade: clampInt(grade, 1, 5),
    createdAt: serverTimestamp(),
  };

  const workspaceData = {
    studentUid: user.uid,
    displayName,
    grade: clampInt(grade, 1, 5),
    linkCode,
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
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'users', user.uid), profileData);
  batch.set(doc(db, 'linkCodes', linkCode), linkCodeData);
  batch.set(doc(db, 'students', user.uid), workspaceData);

  try {
    await batch.commit();
    return {
      uid: user.uid,
      role: 'student',
      displayName,
      email,
      grade: clampInt(grade, 1, 5) as GradeLevel,
      linkCode,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `students/${user.uid}`);
  }
}

export async function createWatcherAccount(params: {
  user: User;
  role: 'teacher' | 'parent';
  displayName: string;
  label?: string;
}): Promise<UserProfile> {
  const { user, role } = params;
  const displayName = clampString(
    params.displayName || user.displayName || (role === 'teacher' ? 'Teacher' : 'Parent'),
    80
  );
  const email = clampString(user.email || '', 160);
  const label = clampString(params.label || '', 60);

  const profileData: Record<string, any> = {
    uid: user.uid,
    role,
    displayName,
    email,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (label) profileData.label = label;

  const path = `users/${user.uid}`;
  try {
    await setDoc(doc(db, 'users', user.uid), profileData);
    return {
      uid: user.uid,
      role,
      displayName,
      email,
      ...(label ? { label } : {}),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function linkStudentByCode(
  watcher: UserProfile,
  rawCode: string
): Promise<{ ok: true; studentUid: string; displayName: string } | { ok: false; error: string }> {
  const code = normalizeLinkCode(rawCode);
  if (code.length !== 6) {
    return { ok: false, error: 'Please enter a 6-character student link code.' };
  }
  if (watcher.role !== 'teacher' && watcher.role !== 'parent') {
    return { ok: false, error: 'Only teacher or parent accounts can link students.' };
  }

  let codeSnap;
  try {
    codeSnap = await getDoc(doc(db, 'linkCodes', code));
  } catch (error) {
    console.error('Failed to look up link code:', error);
    return { ok: false, error: 'Could not look up that code right now. Please try again.' };
  }

  if (!codeSnap.exists()) {
    return { ok: false, error: 'No student found with that code. Check the 6 letters/numbers and try again.' };
  }

  const codeData = codeSnap.data() as {
    code: string;
    studentUid: string;
    studentDisplayName: string;
    grade: GradeLevel;
  };

  if (codeData.studentUid === watcher.uid) {
    return { ok: false, error: 'You cannot link your own account as a student.' };
  }

  try {
    const alreadyLinked = await getDoc(
      doc(db, 'users', watcher.uid, 'linkedStudents', codeData.studentUid)
    );
    if (alreadyLinked.exists()) {
      return {
        ok: true,
        studentUid: codeData.studentUid,
        displayName: codeData.studentDisplayName,
      };
    }
  } catch {
    // continue to batch write
  }

  const watcherDoc: Record<string, any> = {
    studentUid: codeData.studentUid,
    watcherUid: watcher.uid,
    watcherName: clampString(watcher.displayName, 80),
    role: watcher.role,
    linkCode: codeData.code,
    createdAt: serverTimestamp(),
  };
  if (watcher.label) {
    watcherDoc.label = clampString(watcher.label, 60);
  }

  const indexDoc = {
    studentUid: codeData.studentUid,
    displayName: clampString(codeData.studentDisplayName, 80),
    grade: clampInt(codeData.grade, 1, 5),
    linkCode: codeData.code,
    linkedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'students', codeData.studentUid, 'watchers', watcher.uid), watcherDoc);
  batch.set(doc(db, 'users', watcher.uid, 'linkedStudents', codeData.studentUid), indexDoc);

  try {
    await batch.commit();
    return {
      ok: true,
      studentUid: codeData.studentUid,
      displayName: codeData.studentDisplayName,
    };
  } catch (error) {
    console.error('Failed to link student:', error);
    return { ok: false, error: 'Could not link that student account. Please try again.' };
  }
}

export async function revokeWatcher(studentUid: string, watcherUid: string): Promise<void> {
  const path = `students/${studentUid}/watchers/${watcherUid}`;
  try {
    await deleteDoc(doc(db, 'students', studentUid, 'watchers', watcherUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function unlinkStudentFromWatcher(watcherUid: string, studentUid: string): Promise<void> {
  const indexPath = `users/${watcherUid}/linkedStudents/${studentUid}`;
  try {
    await deleteDoc(doc(db, 'students', studentUid, 'watchers', watcherUid)).catch(() => {});
    await deleteDoc(doc(db, 'users', watcherUid, 'linkedStudents', studentUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, indexPath);
  }
}

export async function syncStudentWorkspacePatch(
  studentUid: string,
  patch: Partial<{
    displayName: string;
    grade: GradeLevel;
    starsEarned: number;
    quizzesCompleted: number;
    questionsAnswered: number;
    correctAnswers: number;
    minutesSpentToday: number;
    dailyGoalMinutes: number;
    lastActiveDate: string;
    currentActivity: string;
    masteredTopics: string[];
    needsPractice: string[];
  }>
): Promise<void> {
  const safePatch: Record<string, any> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.displayName !== undefined) safePatch.displayName = clampString(patch.displayName, 80) || 'Explorer';
  if (patch.grade !== undefined) safePatch.grade = clampInt(patch.grade, 1, 5);
  if (patch.starsEarned !== undefined) safePatch.starsEarned = clampInt(patch.starsEarned, 0, 1000000);
  if (patch.quizzesCompleted !== undefined) safePatch.quizzesCompleted = clampInt(patch.quizzesCompleted, 0, 100000);
  if (patch.questionsAnswered !== undefined) safePatch.questionsAnswered = clampInt(patch.questionsAnswered, 0, 1000000);
  if (patch.correctAnswers !== undefined) safePatch.correctAnswers = clampInt(patch.correctAnswers, 0, 1000000);
  if (patch.minutesSpentToday !== undefined) safePatch.minutesSpentToday = clampInt(patch.minutesSpentToday, 0, 1440);
  if (patch.dailyGoalMinutes !== undefined) safePatch.dailyGoalMinutes = clampInt(patch.dailyGoalMinutes, 5, 180);
  if (patch.lastActiveDate !== undefined && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(patch.lastActiveDate)) {
    safePatch.lastActiveDate = patch.lastActiveDate;
  }
  if (patch.currentActivity !== undefined) safePatch.currentActivity = clampString(patch.currentActivity, 120) || 'Active';
  if (patch.masteredTopics !== undefined) safePatch.masteredTopics = clampStringList(patch.masteredTopics);
  if (patch.needsPractice !== undefined) safePatch.needsPractice = clampStringList(patch.needsPractice);

  const path = `students/${studentUid}`;
  try {
    await updateDoc(doc(db, 'students', studentUid), safePatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateStudentGradeAndName(params: {
  studentUid: string;
  linkCode?: string;
  grade: GradeLevel;
  displayName?: string;
}): Promise<void> {
  const { studentUid, linkCode, grade, displayName } = params;
  const safeGrade = clampInt(grade, 1, 5) as GradeLevel;
  const patch: Record<string, any> = { grade: safeGrade, updatedAt: serverTimestamp() };
  if (displayName) patch.displayName = clampString(displayName, 80);

  try {
    await updateDoc(doc(db, 'students', studentUid), patch);
    const userPatch: Record<string, any> = { grade: safeGrade, updatedAt: serverTimestamp() };
    if (displayName) userPatch.displayName = clampString(displayName, 80);
    await updateDoc(doc(db, 'users', studentUid), userPatch);
    if (linkCode) {
      const codePatch: Record<string, any> = { grade: safeGrade };
      if (displayName) codePatch.studentDisplayName = clampString(displayName, 80);
      await updateDoc(doc(db, 'linkCodes', linkCode), codePatch);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${studentUid}`);
  }
}

export async function logStudentActivity(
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
): Promise<void> {
  const data: Record<string, any> = {
    studentUid,
    type: payload.type,
    subject: payload.subject,
    grade: clampInt(payload.grade, 1, 5),
    title: clampString(payload.title, 120) || 'Activity',
    detail: clampString(payload.detail, 500),
    createdAt: serverTimestamp(),
  };

  if (typeof payload.isCorrect === 'boolean') data.isCorrect = payload.isCorrect;
  if (typeof payload.score === 'number') data.score = clampInt(payload.score, 0, 1000);
  if (typeof payload.total === 'number') data.total = clampInt(payload.total, 0, 1000);

  const path = `students/${studentUid}/activities`;
  try {
    await addDoc(collection(db, 'students', studentUid, 'activities'), data);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveTutorMessage(
  studentUid: string,
  payload: {
    sender: 'child' | 'robot';
    text: string;
    subject: SubjectId;
    grade: GradeLevel;
  }
): Promise<void> {
  const cleanText = clampString(payload.text, 4000);
  if (!cleanText) return;

  const path = `students/${studentUid}/messages`;
  try {
    await addDoc(collection(db, 'students', studentUid, 'messages'), {
      studentUid,
      sender: payload.sender,
      text: cleanText,
      subject: payload.subject,
      grade: clampInt(payload.grade, 1, 5),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function sendGuardianNote(
  studentUid: string,
  author: UserProfile,
  rawText: string
): Promise<void> {
  const text = clampString(rawText, 500);
  if (!text || (author.role !== 'teacher' && author.role !== 'parent')) return;

  const path = `students/${studentUid}/notes`;
  try {
    await addDoc(collection(db, 'students', studentUid, 'notes'), {
      studentUid,
      authorUid: author.uid,
      authorName: clampString(author.displayName, 80),
      authorRole: author.role,
      text,
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markNoteRead(studentUid: string, noteId: string): Promise<void> {
  const path = `students/${studentUid}/notes/${noteId}`;
  try {
    await updateDoc(doc(db, 'students', studentUid, 'notes', noteId), { isRead: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateStudentDailyGoal(
  studentUid: string,
  dailyGoalMinutes: number
): Promise<void> {
  const path = `students/${studentUid}`;
  try {
    await updateDoc(doc(db, 'students', studentUid), {
      dailyGoalMinutes: clampInt(dailyGoalMinutes, 5, 180),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function workspaceToProgress(ws: StudentWorkspace) {
  return {
    starsEarned: ws.starsEarned,
    quizzesCompleted: ws.quizzesCompleted,
    questionsAnswered: ws.questionsAnswered,
    correctAnswers: ws.correctAnswers,
    completedLessons: ws.masteredTopics,
    masteredTopics: ws.masteredTopics,
    needsPractice: ws.needsPractice,
    minutesSpentToday: ws.minutesSpentToday,
    dailyGoalMinutes: ws.dailyGoalMinutes,
    lastActiveDate: ws.lastActiveDate,
  };
}
