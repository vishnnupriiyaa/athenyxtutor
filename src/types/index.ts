export type GradeLevel = 1 | 2 | 3 | 4 | 5;

export type SubjectId =
  | 'math'
  | 'english'
  | 'science'
  | 'evs'
  | 'reading'
  | 'logic'
  | 'gk'
  | 'homework';

export type RobotState =
  | 'idle'
  | 'blinking'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'happy'
  | 'celebrating'
  | 'encouraging'
  | 'sleeping';

export interface ChatMessage {
  id: string;
  sender: 'child' | 'robot';
  text: string;
  timestamp: number;
  subject?: SubjectId;
  grade?: GradeLevel;
  suggestedPrompts?: string[];
}

export interface QuizQuestion {
  id: string;
  grade: GradeLevel;
  subject: SubjectId;
  topic: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  hint: string;
  difficulty?: 'easy' | 'medium' | 'challenge';
}

export interface SubjectMeta {
  id: SubjectId;
  title: string;
  icon: string;
  shortDesc: string;
  badge: string;
  gradient: string;
  topics: {
    title: string;
    description: string;
    sampleQuestion: string;
  }[];
}

export interface StudentProgress {
  starsEarned: number;
  quizzesCompleted: number;
  questionsAnswered: number;
  correctAnswers: number;
  completedLessons: string[];
  masteredTopics: string[];
  needsPractice: string[];
  minutesSpentToday: number;
  dailyGoalMinutes: number;
  lastActiveDate: string;
}

export interface ParentSettings {
  dailyGoalMinutes: number;
  voiceSpeed: number; // 0.8 - 1.2
  voicePitch: number; // 0.9 - 1.4
  soundEffectsEnabled: boolean;
  autoSpeakResponses: boolean;
  strictSafetyFilter: boolean;
  studentNickname: string;
}

export type UserRole = 'student' | 'teacher' | 'parent';

export interface UserProfile {
  uid: string;
  role: UserRole;
  displayName: string;
  email: string;
  grade?: GradeLevel;
  linkCode?: string;
  label?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface StudentWorkspace {
  studentUid: string;
  displayName: string;
  grade: GradeLevel;
  linkCode: string;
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
  createdAt?: any;
  updatedAt?: any;
}

export interface StudentWatcher {
  studentUid: string;
  watcherUid: string;
  watcherName: string;
  role: 'teacher' | 'parent';
  linkCode: string;
  label?: string;
  createdAt?: any;
}

export interface LinkedStudentIndex {
  studentUid: string;
  displayName: string;
  grade: GradeLevel;
  linkCode: string;
  linkedAt?: any;
}

export type ActivityType =
  | 'chat_question'
  | 'quiz_answer'
  | 'quiz_complete'
  | 'subject_explore'
  | 'grade_change';

export interface StudentActivity {
  id?: string;
  studentUid: string;
  type: ActivityType;
  subject: SubjectId;
  grade: GradeLevel;
  title: string;
  detail: string;
  isCorrect?: boolean;
  score?: number;
  total?: number;
  createdAt?: any;
}

export interface TutorTranscriptMessage {
  id?: string;
  studentUid: string;
  sender: 'child' | 'robot';
  text: string;
  subject: SubjectId;
  grade: GradeLevel;
  createdAt?: any;
}

export interface GuardianNote {
  id?: string;
  studentUid: string;
  authorUid: string;
  authorName: string;
  authorRole: 'teacher' | 'parent';
  text: string;
  isRead: boolean;
  createdAt?: any;
}

