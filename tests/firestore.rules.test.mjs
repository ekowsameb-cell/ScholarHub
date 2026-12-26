// Security-rules tests. Run with:  npm run test:rules   (needs Java for the Firestore emulator)
import { readFileSync } from 'node:fs';
import { test, before, after, beforeEach } from 'node:test';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs } from 'firebase/firestore';

let env;
const A = 'school-a';
const B = 'school-b';
const as = (uid, role, schoolId = A) => env.authenticatedContext(uid, { role, schoolId }).firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-scholarhub',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(async () => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'students/s1'), { studentId: 's1', parentId: 'p1', schoolId: A, currentBalance: 500, fullName: 'Ama' });
    await setDoc(doc(db, 'students/s2'), { studentId: 's2', parentId: 'p2', schoolId: A, currentBalance: 300, fullName: 'Kojo' });
    await setDoc(doc(db, 'students/s9'), { studentId: 's9', parentId: 'p9', schoolId: B, currentBalance: 0, fullName: 'Yaw' });
    await setDoc(doc(db, 'grades/g1'), { gradeId: 'g1', studentId: 's1', schoolId: A, total: 80 });
    await setDoc(doc(db, 'grades/g2'), { gradeId: 'g2', studentId: 's2', schoolId: A, total: 70 });
    await setDoc(doc(db, 'users/admin1'), { uid: 'admin1', role: 'Admin', schoolId: A, isActive: true });
    await setDoc(doc(db, 'users/owner1'), { uid: 'owner1', role: 'Owner', schoolId: A, isActive: true });
    await setDoc(doc(db, 'users/t1'), { uid: 't1', role: 'Teacher', schoolId: A, isActive: true, fullName: 'Kofi' });
    await setDoc(doc(db, 'payrollLedger/l1'), { staffId: 't1', schoolId: A, net: 2000 });
    await setDoc(doc(db, 'payrollLedger/l2'), { staffId: 't2', schoolId: A, net: 2500 });
  });
});

test('signed-out users read nothing', async () => {
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'students/s1')));
});

test('accounts without a school claim read nothing', async () => {
  await assertFails(getDoc(doc(env.authenticatedContext('x').firestore(), 'students/s1')));
});

test('staff cannot read another school', async () => {
  const db = as('admin1', 'Admin');
  await assertSucceeds(getDocs(query(collection(db, 'students'), where('schoolId', '==', A))));
  await assertFails(getDoc(doc(db, 'students/s9')));
  await assertFails(getDocs(query(collection(db, 'students'), where('schoolId', '==', B))));
});

test('writes cannot move data into another school', async () => {
  const db = as('admin1', 'Admin');
  await assertFails(setDoc(doc(db, 'students/new'), { studentId: 'new', schoolId: B }));
  await assertSucceeds(setDoc(doc(db, 'students/new'), { studentId: 'new', schoolId: A }));
});

test('parents see only their own children and those grades', async () => {
  const db = as('p1', 'Parent');
  await assertSucceeds(getDocs(query(collection(db, 'students'), where('schoolId', '==', A), where('parentId', '==', 'p1'))));
  await assertFails(getDocs(query(collection(db, 'students'), where('schoolId', '==', A))));
  await assertFails(getDoc(doc(db, 'students/s2')));
  await assertSucceeds(getDoc(doc(db, 'grades/g1')));
  await assertFails(getDoc(doc(db, 'grades/g2')));
  await assertFails(setDoc(doc(db, 'grades/g1'), { gradeId: 'g1', studentId: 's1', schoolId: A, total: 100 }));
});

test('cashier can change only a fee balance', async () => {
  const db = as('c1', 'Cashier');
  await assertSucceeds(updateDoc(doc(db, 'students/s1'), { currentBalance: 200 }));
  await assertFails(updateDoc(doc(db, 'students/s1'), { fullName: 'Changed' }));
  await assertSucceeds(setDoc(doc(db, 'feeTransactions/t1'), { transactionId: 't1', studentId: 's1', schoolId: A, amountPaid: 300 }));
});

test('teachers can write grades but not fees or users', async () => {
  const db = as('t1', 'Teacher');
  await assertSucceeds(setDoc(doc(db, 'grades/g3'), { gradeId: 'g3', studentId: 's1', schoolId: A, total: 60 }));
  await assertFails(setDoc(doc(db, 'feeTransactions/t2'), { transactionId: 't2', studentId: 's1', schoolId: A }));
  await assertFails(setDoc(doc(db, 'users/t2'), { uid: 't2', role: 'Admin', schoolId: A }));
});

test('payroll: staff see only their own records', async () => {
  const t = as('t1', 'Teacher');
  await assertSucceeds(getDocs(query(collection(t, 'payrollLedger'), where('schoolId', '==', A), where('staffId', '==', 't1'))));
  await assertFails(getDocs(query(collection(t, 'payrollLedger'), where('schoolId', '==', A))));
  await assertSucceeds(getDocs(query(collection(as('owner1', 'Owner'), 'payrollLedger'), where('schoolId', '==', A))));
});

test('only an Owner can create or edit an Owner', async () => {
  const admin = as('admin1', 'Admin');
  await assertFails(setDoc(doc(admin, 'users/x'), { uid: 'x', role: 'Owner', schoolId: A, isActive: true }));
  await assertFails(updateDoc(doc(admin, 'users/owner1'), { isActive: false }));
  await assertSucceeds(setDoc(doc(admin, 'users/x'), { uid: 'x', role: 'Teacher', schoolId: A, isActive: true }));
  await assertSucceeds(setDoc(doc(as('owner1', 'Owner'), 'users/y'), { uid: 'y', role: 'Owner', schoolId: A, isActive: true }));
});

test('users can edit their own profile but not their role', async () => {
  const db = as('t1', 'Teacher');
  await assertSucceeds(updateDoc(doc(db, 'users/t1'), { fullName: 'Kofi Mensah' }));
  await assertFails(updateDoc(doc(db, 'users/t1'), { role: 'Owner' }));
});

test('the journal is append-only', async () => {
  const db = as('c1', 'Cashier');
  const entry = { entryId: 'je1', schoolId: A, lines: [], totalDebit: 100, isReversed: false, reversalEntryId: null };
  await assertSucceeds(setDoc(doc(db, 'journalEntries/je1'), entry));
  await assertSucceeds(updateDoc(doc(db, 'journalEntries/je1'), { isReversed: true, reversalEntryId: 'je2' }));
  await assertFails(updateDoc(doc(db, 'journalEntries/je1'), { totalDebit: 1 }));
  await assertFails(deleteDoc(doc(db, 'journalEntries/je1')));
  await assertFails(deleteDoc(doc(db, 'feeTransactions/x')));
  await assertFails(setDoc(doc(as('t1', 'Teacher'), 'journalEntries/je3'), { ...entry, entryId: 'je3' }));
});
