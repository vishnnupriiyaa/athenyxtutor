import React, { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { GuardianNote, StudentWatcher, UserProfile } from '../../types';
import { markNoteRead, revokeWatcher } from '../../lib/activitySync';
import {
  demoGetStudentNotes,
  demoGetStudentWatchers,
  demoMarkNoteRead,
  demoRevokeWatcher,
  isDemoUid,
  subscribeDemoStore,
} from '../../lib/demoStore';
import { X, Copy, Check, Trash2, LogOut, MessageSquare, Users } from 'lucide-react';

interface StudentAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile;
  onSignOut: () => Promise<void>;
}

export const StudentAccountModal: React.FC<StudentAccountModalProps> = ({
  isOpen,
  onClose,
  profile,
  onSignOut,
}) => {
  const [watchers, setWatchers] = useState<StudentWatcher[]>([]);
  const [notes, setNotes] = useState<GuardianNote[]>([]);
  const [copied, setCopied] = useState(false);

  const isDemo = isDemoUid(profile.uid);

  useEffect(() => {
    if (!isOpen || !profile.uid) return;

    if (isDemo) {
      const refresh = () => {
        setWatchers(demoGetStudentWatchers(profile.uid));
        setNotes(demoGetStudentNotes(profile.uid));
      };
      refresh();
      return subscribeDemoStore(refresh);
    }

    const unsubWatchers = onSnapshot(
      query(collection(db, 'students', profile.uid, 'watchers'), limit(30)),
      (snap) => {
        setWatchers(snap.docs.map((d) => d.data() as StudentWatcher));
      },
      (err) => console.error('Watchers listener error:', err)
    );

    const unsubNotes = onSnapshot(
      query(
        collection(db, 'students', profile.uid, 'notes'),
        orderBy('createdAt', 'desc'),
        limit(20)
      ),
      (snap) => {
        setNotes(snap.docs.map((d) => ({ id: d.id, ...(d.data() as GuardianNote) })));
      },
      (err) => console.error('Notes listener error:', err)
    );

    return () => {
      unsubWatchers();
      unsubNotes();
    };
  }, [isOpen, profile.uid, isDemo]);

  if (!isOpen) return null;

  const handleCopyCode = async () => {
    if (!profile.linkCode) return;
    try {
      await navigator.clipboard.writeText(profile.linkCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/40 backdrop-blur-sm">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 max-w-lg w-full max-h-[92dvh] sm:max-h-[90vh] overflow-y-auto shadow-xl pb-safe">
        <div className="sm:hidden w-10 h-1 bg-slate-200 rounded-full mx-auto mt-2.5" />
        <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500">
              Student Account · Grade {profile.grade}
            </div>
            <h2 className="text-lg font-bold text-slate-900">{profile.displayName}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5 sm:space-y-6">
          {/* Student Link Code */}
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="text-xs font-semibold text-slate-700">
              Your Family & Teacher Link Code
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Share this 6-character code with your parent or teacher so they can see your learning progress and send notes.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-2xl font-mono font-bold tracking-[0.18em] text-slate-900 tabular-nums">
                {profile.linkCode || '------'}
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Code'}</span>
              </button>
            </div>
          </div>

          {/* Notes from Teacher & Parent */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <MessageSquare className="w-4 h-4 text-indigo-600" />
              <span>Messages from Teachers & Parents</span>
            </div>
            {notes.length === 0 ? (
              <p className="text-xs text-slate-500">
                No notes yet. When your teacher or parent sends a message, it will appear here.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border-t border-slate-100">
                {notes.map((n) => (
                  <div key={n.id} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-3">
                    <div className="space-y-1">
                      <div className="text-xs text-slate-500">
                        {n.authorName} · {n.authorRole === 'teacher' ? 'Teacher' : 'Parent'}
                      </div>
                      <p className="text-sm text-slate-800">{n.text}</p>
                    </div>
                    {!n.isRead && n.id && (
                      <button
                        type="button"
                        onClick={() =>
                          isDemo
                            ? demoMarkNoteRead(profile.uid, n.id!)
                            : markNoteRead(profile.uid, n.id!)
                        }
                        className="self-start text-xs font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap shrink-0 py-1"
                      >
                        Mark Read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Linked Watchers */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <Users className="w-4 h-4 text-slate-600" />
              <span>Connected Parents & Teachers</span>
            </div>
            {watchers.length === 0 ? (
              <p className="text-xs text-slate-500">
                No parents or teachers connected yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border-t border-slate-100">
                {watchers.map((w) => (
                  <div key={w.watcherUid} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {w.watcherName}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {w.role === 'teacher' ? 'Teacher' : 'Parent'}
                        {w.label ? ` · ${w.label}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        isDemo
                          ? demoRevokeWatcher(profile.uid, w.watcherUid)
                          : revokeWatcher(profile.uid, w.watcherUid)
                      }
                      className="inline-flex items-center gap-1 px-3 py-2 min-h-[38px] rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500 truncate max-w-[210px] sm:max-w-[260px]">
              {profile.email}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
