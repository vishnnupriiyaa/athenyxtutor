# Athenyx Tutor Security Specification

## 1. Data Invariants
1. **PII Isolation**: User emails live exclusively inside `/users/{userId}` and can only be read (`get`) by `request.auth.uid == userId`. No `list` access exists on `/users`.
2. **Role Immutability**: A user's role (`student`, `teacher`, or `parent`) is set once at account creation and can never be modified via client updates.
3. **Student-Centric Ownership**: Only the owning student can write their learning state (`/students/{studentUid}`), activities (`/activities`), and tutor messages (`/messages`), except linked teachers/parents may update `dailyGoalMinutes` and post encouraging notes (`/notes`).
4. **Code-Verified Linking (Atomicity)**: A teacher or parent may only create `/students/{studentUid}/watchers/{watcherUid}` when:
   - `watcherUid == request.auth.uid`
   - Their `/users/{uid}.role` is `'teacher'` or `'parent'` matching `incoming().role`
   - `/linkCodes/{incoming().linkCode}.studentUid == studentUid`
   - `/users/{watcherUid}/linkedStudents/{studentUid}` exists in the same atomic batch (`existsAfter`).
5. **Instant Revocation**: Deleting `/students/{studentUid}/watchers/{watcherUid}` immediately revokes that teacher/parent's access to `/students/{studentUid}` and all subcollections (`activities`, `messages`, `notes`).
6. **Verified Accounts & Temporal Integrity**: All writes require `request.auth.token.email_verified == true` and enforce `createdAt == request.time` / `updatedAt == request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read of student workspace**: `GET /students/stu_1` with `auth: null`.
2. **Cross-user PII snooping**: Teacher `GET /users/stu_1` trying to read student email.
3. **Link code enumeration**: Teacher `LIST /linkCodes` trying to scrape all student codes.
4. **Role escalation on profile update**: Student `UPDATE /users/stu_1` with `{ role: "teacher" }`.
5. **Shadow/ghost field on user creation**: Student `CREATE /users/stu_1` with extra `{ isAdmin: true }`.
6. **Impersonating watcher link without valid code**: Teacher `CREATE /students/stu_1/watchers/tea_1` with bogus `linkCode: "AAAAAA"`.
7. **Non-atomic orphan link**: Teacher `CREATE /students/stu_1/watchers/tea_1` without batched `/users/tea_1/linkedStudents/stu_1`.
8. **Student self-linking as teacher**: Student `CREATE /students/stu_2/watchers/stu_1` claiming `{ role: "teacher" }`.
9. **Unauthorized activity read**: Unlinked parent `LIST /students/stu_1/activities`.
10. **Parent forging student quiz scores**: Linked parent `UPDATE /students/stu_1` with `{ starsEarned: 9999 }`.
11. **Value/ID poisoning**: Student `CREATE /students/stu_1/messages/msg_1` with `text` of length 5000 (over 4000 limit) or `studentUid: "other_user"`.
12. **Client-forged timestamp / email spoofing**: User with `email_verified: false` or `createdAt` set to a past client date writing to `/students/stu_1/notes/note_1`.
