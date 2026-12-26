// src/dbAdapter.ts
import { db } from './firebase';
import { collection, setDoc, doc, onSnapshot, query, where } from 'firebase/firestore';
import type { Query } from 'firebase/firestore';
import { DEMO_MODE } from './config';


import {
  mockUsers, mockStudents, mockClasses, mockSubjects, mockGrades,
  mockAttendance, mockFeeTransactions, mockLessonPlans, mockTasks,
  mockApprovals, mockTimetableSlots, mockMessages, mockAnnouncements, calculateWAECGrade,
  mockCompensationProfiles, mockSalaryApprovalRequests, mockPayrollHistoricalLedger,
  // Type imports
  type User, type Student, type Class, type Subject, type Grade,
  type AttendanceRecord, type FeeTransaction, type LessonPlan,
  type Task, type ApprovalRequest, type TimetableSlot,
  type ChatMessage, type Announcement,
  type StaffCompensationProfile, type SalaryApprovalRequest, type PayrollHistoricalLedgerItem
} from './data/mockData';
import {
  DEFAULT_TENANT, STANDARD_GHANA_COA, MOCK_TAX_RATES, MOCK_FISCAL_PERIODS,
  MOCK_INVOICES, MOCK_PAYMENTS, MOCK_EXPENSES, MOCK_SUPPLIER_BILLS,
  MOCK_JOURNAL_ENTRIES, MOCK_AUDIT_LOGS,
  type Tenant, type COAItem, type JournalEntry, type UFEInvoice,
  type UFEPayment, type UFEExpense, type UFESupplierBill, type UFETaxRate,
  type FiscalPeriod, type AuditLog
} from './data/ufeMockData';
import { calculateGhanaPayroll } from './utils/payrollCompliance';
import { postJournalEntry } from './utils/ufeEngine';


// Safe localStorage initialization wrapper
const getOrInit = <T>(key: string, initialData: T[]): T[] => {
  const existing = localStorage.getItem(key);
  if (existing) {
    try {
      return JSON.parse(existing);
    } catch (e) {
      console.error(`Failed to parse local storage key: ${key}`, e);
    }
  }
  localStorage.setItem(key, JSON.stringify(initialData));
  return initialData;
};

/** Sample records are seeded only in demo mode; a real school starts empty. */
const seed = <T>(data: T[]): T[] => (DEMO_MODE ? data : []);

// State initializers
export const dbInit = () => {
  const users = getOrInit<User>('sh_users', seed(mockUsers));
  let usersUpdated = false;
  seed(mockUsers).forEach(seedUser => {
    if (!users.some(u => u.uid === seedUser.uid || u.role === seedUser.role)) {
      users.push(seedUser);
      usersUpdated = true;
    }
  });
  if (usersUpdated) {
    localStorage.setItem('sh_users', JSON.stringify(users));
  }

  getOrInit<Student>('sh_students', seed(mockStudents));
  getOrInit<Class>('sh_classes', seed(mockClasses));
  getOrInit<Subject>('sh_subjects', seed(mockSubjects));
  getOrInit<Grade>('sh_grades', seed(mockGrades));
  getOrInit<AttendanceRecord>('sh_attendance', seed(mockAttendance));
  getOrInit<FeeTransaction>('sh_feeTransactions', seed(mockFeeTransactions));
  getOrInit<LessonPlan>('sh_lessonPlans', seed(mockLessonPlans));
  getOrInit<Task>('sh_tasks', seed(mockTasks));
  getOrInit<ApprovalRequest>('sh_approvals', seed(mockApprovals));
  getOrInit<TimetableSlot>('sh_timetable', seed(mockTimetableSlots));
  getOrInit<ChatMessage>('sh_messages', seed(mockMessages));
  getOrInit<Announcement>('sh_announcements', seed(mockAnnouncements));
  getOrInit<StaffCompensationProfile>('sh_compensation_profiles', seed(mockCompensationProfiles));
  getOrInit<SalaryApprovalRequest>('sh_salary_approvals', seed(mockSalaryApprovalRequests));
  getOrInit<PayrollHistoricalLedgerItem>('sh_payroll_ledger', seed(mockPayrollHistoricalLedger));
  // UFE Core Engine Initializers
  getOrInit<Tenant>('sh_tenant', seed([DEFAULT_TENANT]));
  getOrInit<COAItem>('sh_chart_of_accounts', seed(STANDARD_GHANA_COA));
  getOrInit<UFETaxRate>('sh_tax_rates', MOCK_TAX_RATES);
  getOrInit<FiscalPeriod>('sh_fiscal_periods', seed(MOCK_FISCAL_PERIODS));
  getOrInit<UFEInvoice>('sh_ufe_invoices', seed(MOCK_INVOICES));
  getOrInit<UFEPayment>('sh_ufe_payments', seed(MOCK_PAYMENTS));
  getOrInit<UFEExpense>('sh_ufe_expenses', seed(MOCK_EXPENSES));
  getOrInit<UFESupplierBill>('sh_supplier_bills', seed(MOCK_SUPPLIER_BILLS));
  getOrInit<JournalEntry>('sh_journal_entries', seed(MOCK_JOURNAL_ENTRIES));
  getOrInit<AuditLog>('sh_ufe_audit_logs', seed(MOCK_AUDIT_LOGS));
};

// Initialize DB immediately
dbInit();

// -----------------------------------------------------------------------
// Firestore collection name map  (localStorage key → Firestore collection)
// -----------------------------------------------------------------------
const COLLECTION_MAP: Record<string, string> = {
  sh_users:                 'users',
  sh_students:              'students',
  sh_classes:               'classes',
  sh_subjects:              'subjects',
  sh_grades:                'grades',
  sh_attendance:            'attendance',
  sh_feeTransactions:       'feeTransactions',
  sh_lessonPlans:           'lessonPlans',
  sh_approvals:             'approvals',
  sh_tasks:                 'tasks',
  sh_timetable:             'timetable',
  sh_assignments:           'assignments',
  sh_compensation_profiles: 'compensationProfiles',
  sh_salary_approvals:      'salaryApprovals',
  sh_payroll_ledger:        'payrollLedger',
  sh_tenant:                'tenants',
  sh_chart_of_accounts:     'chartOfAccounts',
  sh_tax_rates:             'taxRates',
  sh_fiscal_periods:        'fiscalPeriods',
  sh_ufe_invoices:          'invoices',
  sh_ufe_payments:          'payments',
  sh_ufe_expenses:          'expenses',
  sh_supplier_bills:        'supplierInvoices',
  sh_journal_entries:       'journalEntries',
  sh_ufe_audit_logs:        'auditLogs',
};

/** Returns the best document ID for an item (checks common id fields). */
const getDocId = (item: Record<string, unknown>): string | null => {
  const idFields = [
    'uid', 'studentId', 'classId', 'subjectId', 'gradeId',
    'assignmentId', 'transactionId', 'planId', 'taskId', 'approvalId',
    'slotId', 'timetableId', 'attendanceId', 'accountId', 'entryId',
    'invoiceId', 'paymentId', 'expenseId', 'billId', 'taxRateId',
    'periodId', 'logId', 'tenantId', 'id',
  ];
  for (const f of idFields) {
    if (item[f] && typeof item[f] === 'string') return item[f] as string;
  }
  // AttendanceRecord uses date + classId as composite key
  if (item['date'] && item['classId']) {
    return `${item['date']}_${item['classId']}`;
  }
  return null;
};


// -----------------------------------------------------------------------
// Cloud sync context: set by AuthContext after a real (non-demo) sign-in.
// -----------------------------------------------------------------------
interface SyncContext { uid: string; role: User['role']; schoolId: string }
/** Records whose own ids repeat between schools (account codes, months), so the doc id gets the school prefix. */
const PER_SCHOOL_IDS = new Set(['sh_chart_of_accounts', 'sh_fiscal_periods', 'sh_tax_rates']);
let syncContext: SyncContext | null = null;

/**
 * Push only the items that changed since the last save to Firestore, stamped with the signed-in
 * user's schoolId (the security rules require it). Fire-and-forget: never blocks the UI.
 */
const syncCollection = async (key: string, list: unknown[], previous: unknown[]): Promise<void> => {
  const collName = COLLECTION_MAP[key];
  if (!collName || !syncContext) return; // demo mode or not signed in: local only
  const { schoolId } = syncContext;
  const before = new Map<string, string>();
  (previous as Record<string, unknown>[]).forEach(item => {
    const id = getDocId(item);
    if (id) before.set(id, JSON.stringify(item));
  });
  try {
    await Promise.all(
      (list as Record<string, unknown>[]).map(item => {
        const id = getDocId(item);
        if (!id || before.get(id) === JSON.stringify(item)) return Promise.resolve();
        const docId = PER_SCHOOL_IDS.has(key) ? `${schoolId}__${id}` : id;
        return setDoc(doc(db, collName, docId), { ...item, schoolId });
      })
    );
  } catch (err) {
    console.error('Firestore push error for', key, err);
  }
};

// Local Storage Getters & Setters
const getList = <T>(key: string, fallback: T[] = []): T[] => {
  const data = localStorage.getItem(key);
  if (!data) return fallback;
  try {
    return JSON.parse(data);
  } catch {
    return fallback;
  }
};

/**
 * Saves list to localStorage then asynchronously pushes to Firestore.
 * The Firestore push is fire-and-forget so it never blocks the UI.
 */
const saveList = <T>(key: string, list: T[]) => {
  const previous = getList<unknown>(key);
  localStorage.setItem(key, JSON.stringify(list));
  // Non-blocking push of the changed items to Firestore
  syncCollection(key, list as unknown[], previous).catch(() => { /* already logged */ });
};

// -----------------------------------------------------------------------
// Real-time pull sync: Firestore → localStorage (production mode only).
// Every query is scoped to the signed-in user's school so it matches firestore.rules.
// Parents only receive their own children's records.
// -----------------------------------------------------------------------
let snapshotUnsubscribers: (() => void)[] = [];

/** Collections a parent may read school-wide (no personal data). */
const PARENT_SCHOOL_WIDE = new Set(['classes', 'subjects', 'timetable']);
/** Collections a parent may read for their own children, keyed by studentId. */
const PARENT_PER_CHILD = new Set(['grades', 'feeTransactions']);
/** Payroll collections: only Owner, Admin and Headmaster read them school-wide. */
const PAYROLL = new Set(['compensationProfiles', 'salaryApprovals', 'payrollLedger']);

/** Reference data (chart of accounts, tax rates…) keeps its local defaults until the school saves its own. */
const REFERENCE_KEYS = new Set(['sh_tenant', 'sh_chart_of_accounts', 'sh_tax_rates', 'sh_fiscal_periods']);

const listen = (localKey: string, q: Query) => {
  const unsub = onSnapshot(q, snapshot => {
    if (snapshot.empty && REFERENCE_KEYS.has(localKey)) return;
    const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
    localStorage.setItem(localKey, JSON.stringify(data));
    window.dispatchEvent(new Event('sh_data_updated'));
  }, err => console.error('onSnapshot error for', localKey, err));
  snapshotUnsubscribers.push(unsub);
};

const stopCloudSync = () => {
  snapshotUnsubscribers.forEach(unsub => unsub());
  snapshotUnsubscribers = [];
};

/** Start (or restart) cloud sync for a signed-in user. Pass null on sign-out. */
export const dbSetSyncContext = (ctx: SyncContext | null) => {
  stopCloudSync();
  syncContext = ctx;
  if (!ctx || DEMO_MODE) return;
  const { uid, role, schoolId } = ctx;

  if (role === 'Parent') {
    listen('sh_users', query(collection(db, 'users'), where('uid', '==', uid)));
    Object.entries(COLLECTION_MAP).forEach(([localKey, collName]) => {
      if (PARENT_SCHOOL_WIDE.has(collName)) {
        listen(localKey, query(collection(db, collName), where('schoolId', '==', schoolId)));
      }
    });
    // Children first, then their per-child records.
    const unsub = onSnapshot(
      query(collection(db, 'students'), where('schoolId', '==', schoolId), where('parentId', '==', uid)),
      snapshot => {
        const kids = snapshot.docs.map(d => ({ id: d.id, ...d.data() }) as unknown as Student);
        localStorage.setItem('sh_students', JSON.stringify(kids));
        window.dispatchEvent(new Event('sh_data_updated'));
        const ids = kids.map(k => k.studentId).slice(0, 30); // Firestore 'in' limit
        Object.entries(COLLECTION_MAP).forEach(([localKey, collName]) => {
          if (!PARENT_PER_CHILD.has(collName)) return;
          if (ids.length === 0) { localStorage.setItem(localKey, '[]'); return; }
          listen(localKey, query(collection(db, collName), where('schoolId', '==', schoolId), where('studentId', 'in', ids)));
        });
      },
      err => console.error('onSnapshot error for students', err)
    );
    snapshotUnsubscribers.push(unsub);
    return;
  }

  const managesPayroll = role === 'Owner' || role === 'Admin' || role === 'Headmaster';
  Object.entries(COLLECTION_MAP).forEach(([localKey, collName]) => {
    const inSchool = query(collection(db, collName), where('schoolId', '==', schoolId));
    if (PAYROLL.has(collName) && !managesPayroll) {
      // Other staff see only their own payslips and pay records.
      listen(localKey, query(inSchool, where('staffId', '==', uid)));
    } else if (collName === 'auditLogs' && !(role === 'Owner' || role === 'Admin')) {
      return; // audit log is write-only for everyone else
    } else {
      listen(localKey, inSchool);
    }
  });
};

/** Remove this school's cached records from the browser (shared computers). */
export const dbClearLocalData = () => {
  stopCloudSync();
  syncContext = null;
  Object.keys(localStorage)
    .filter(k => k.startsWith('sh_'))
    .forEach(k => localStorage.removeItem(k));
  dbInit();
};



// USER CRUD
export const dbGetUsers = (): User[] => getList<User>('sh_users');
export const dbUpdateUser = (user: User) => {
  const users = dbGetUsers();
  const index = users.findIndex(u => u.uid === user.uid);
  if (index !== -1) {
    users[index] = user;
  } else {
    users.push(user);
  }
  saveList('sh_users', users);
};

/**
 * Update a user's profile picture.
 * Saves the Base64 dataUrl immediately (localStorage) for instant preview,
 * then uploads to Firebase Storage and stores the download URL.
 */
export const dbUpdateUserProfilePic = async (uid: string, dataUrl: string): Promise<void> => {
  // Persist locally first so it works offline
  const users = dbGetUsers();
  const index = users.findIndex(u => u.uid === uid);
  if (index !== -1) {
    users[index] = { ...users[index], avatar: dataUrl };
    saveList('sh_users', users); // pushes only the changed profile
  }

  // Try uploading to Firebase Storage
  try {
    const { storage } = await import('./firebase');
    const { ref, uploadString, getDownloadURL } = await import('firebase/storage');
    const storageRef = ref(storage, `avatars/${uid}.jpg`);
    await uploadString(storageRef, dataUrl, 'data_url');
    const downloadURL = await getDownloadURL(storageRef);
    // Update with the permanent URL
    const latestUsers = dbGetUsers();
    const i = latestUsers.findIndex(u => u.uid === uid);
    if (i !== -1) {
      latestUsers[i] = { ...latestUsers[i], avatar: downloadURL };
      saveList('sh_users', latestUsers);
    }
  } catch {
    // Firebase Storage not available — local Base64 is used as fallback
    console.info('[dbUpdateUserProfilePic] Firebase Storage unavailable, using local Base64 fallback.');
  }
};

// STUDENT CRUD
export const dbGetStudents = (): Student[] => getList<Student>('sh_students');
export const dbGetStudent = (studentId: string): Student | undefined => {
  return dbGetStudents().find(s => s.studentId === studentId);
};
export const dbUpdateStudent = (student: Student) => {
  const students = dbGetStudents();
  const index = students.findIndex(s => s.studentId === student.studentId);
  if (index !== -1) {
    students[index] = student;
  } else {
    students.push(student);
  }
  saveList('sh_students', students);
};

// CLASS & SUBJECT
export const dbGetClasses = (): Class[] => getList<Class>('sh_classes');
export const dbUpdateClass = (cls: Class) => {
  const classes = dbGetClasses();
  const index = classes.findIndex(c => c.classId === cls.classId);
  if (index !== -1) {
    classes[index] = cls;
  } else {
    classes.push(cls);
  }
  saveList('sh_classes', classes);
};
export const dbDeleteClass = (classId: string) => {
  let classes = dbGetClasses();
  classes = classes.filter(c => c.classId !== classId);
  saveList('sh_classes', classes);
  
  // Cascade soft delete assignments
  const assignments = dbGetAssignments();
  assignments.forEach(a => {
    if (a.classId === classId) a.active = false;
  });
  saveList('sh_assignments', assignments);
};

export const dbGetSubjects = (): Subject[] => getList<Subject>('sh_subjects');
export const dbUpdateSubject = (subject: Subject) => {
  const subjects = dbGetSubjects();
  const index = subjects.findIndex(s => s.subjectId === subject.subjectId);
  if (index !== -1) {
    subjects[index] = subject;
  } else {
    subjects.push(subject);
  }
  saveList('sh_subjects', subjects);
};
export const dbDeleteSubject = (subjectId: string) => {
  let subjects = dbGetSubjects();
  subjects = subjects.filter(s => s.subjectId !== subjectId);
  saveList('sh_subjects', subjects);
  
  // Cascade soft delete assignments
  const assignments = dbGetAssignments();
  assignments.forEach(a => {
    if (a.subjectId === subjectId) a.active = false;
  });
  saveList('sh_assignments', assignments);
};

// ASSIGNMENTS
export interface Assignment {
  assignmentId: string;
  subjectId: string;
  classId: string;
  teacherId?: string;
  active: boolean;
  createdAt: string;
}

export const dbGetAssignments = (): Assignment[] => getList<Assignment>('sh_assignments');
export const dbUpdateAssignment = (assignment: Assignment) => {
  const assignments = dbGetAssignments();
  const index = assignments.findIndex(a => a.assignmentId === assignment.assignmentId);
  if (index !== -1) {
    assignments[index] = assignment;
  } else {
    assignments.push(assignment);
  }
  saveList('sh_assignments', assignments);
};
export const dbDeleteAssignment = (assignmentId: string) => {
  let assignments = dbGetAssignments();
  assignments = assignments.filter(a => a.assignmentId !== assignmentId);
  saveList('sh_assignments', assignments);
};

// GRADES
export const dbGetGrades = (): Grade[] => getList<Grade>('sh_grades');
export const dbSaveGrade = (grade: Omit<Grade, 'gradeId' | 'total' | 'grade'>) => {
  const grades = dbGetGrades();
  const total = grade.ca1 + grade.ca2 + grade.exam;
  const waec = calculateWAECGrade(total);
  
  const existingIndex = grades.findIndex(
    g => g.studentId === grade.studentId && 
         g.subjectId === grade.subjectId && 
         g.term === grade.term
  );

  const finalGrade: Grade = {
    ...grade,
    gradeId: existingIndex !== -1 ? grades[existingIndex].gradeId : `g-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    total,
    grade: waec.grade
  };

  if (existingIndex !== -1) {
    grades[existingIndex] = finalGrade;
  } else {
    grades.push(finalGrade);
  }
  saveList('sh_grades', grades);
  return finalGrade;
};

// ATTENDANCE
export const dbGetAttendance = (): AttendanceRecord[] => getList<AttendanceRecord>('sh_attendance');
export const dbSaveAttendance = (date: string, classId: string, records: { [studentId: string]: 'Present' | 'Absent' | 'Late' }) => {
  const attendance = dbGetAttendance();
  const existingIndex = attendance.findIndex(a => a.date === date && a.classId === classId);
  
  const newRecord: AttendanceRecord = { date, classId, records };
  if (existingIndex !== -1) {
    attendance[existingIndex] = newRecord;
  } else {
    attendance.push(newRecord);
  }
  saveList('sh_attendance', attendance);
  
  // Re-calculate mock student attendance rates
  const students = dbGetStudents();
  const classStudents = students.filter(s => s.classId === classId);
  
  classStudents.forEach(student => {
    const studentRecords = attendance
      .filter(a => a.classId === classId && a.records[student.studentId])
      .map(a => a.records[student.studentId]);
      
    if (studentRecords.length > 0) {
      const presentCount = studentRecords.filter(r => r === 'Present' || r === 'Late').length;
      const rate = (presentCount / studentRecords.length) * 100;
      student.attendanceRate = Math.round(rate * 10) / 10;
      dbUpdateStudent(student);
    }
  });
};

// TRANSACTIONS & PAYMENTS
export const dbGetTransactions = (): FeeTransaction[] => getList<FeeTransaction>('sh_feeTransactions');
/** Fee money comes into this account, by payment method. */
const FEE_PAYMENT_ACCOUNT: Record<FeeTransaction['paymentMethod'], string> = { Cash: '1100', MoMo: '1120' };

/**
 * Record a fee payment taken by the cashier.
 * Lowers the student's balance, issues a receipt, and posts it to the school's books
 * (debit Cash or MoMo, credit Accounts Receivable), so the finance reports include it.
 * A payment larger than the balance owed is refused, so no money goes unrecorded.
 */
export const dbRecordPayment = (
  studentId: string,
  amount: number,
  paymentMethod: 'Cash' | 'MoMo',
  itemsPaidFor: string,
  recordedBy = 'Cashier'
) => {
  const student = dbGetStudent(studentId);
  if (!student) throw new Error('Student not found');

  const paid = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(paid) || paid <= 0) throw new Error('Enter an amount greater than zero.');
  const owed = Math.round(student.currentBalance * 100) / 100;
  if (paid > owed + 0.001) {
    throw new Error(
      `GHS ${paid.toFixed(2)} is more than the GHS ${owed.toFixed(2)} owed. ` +
      'Record the amount owed, or add next term\'s fees to the student first.'
    );
  }

  const transactionId = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const receiptNumber = `SH-REC-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  const today = new Date().toISOString().slice(0, 10);

  // Books first: if the month is closed this throws and nothing else changes.
  postJournalEntry({
    tenantId: dbGetCurrentTenantId(),
    date: today,
    reference: receiptNumber,
    description: `Fee payment from ${student.fullName} (${itemsPaidFor}) via ${paymentMethod}`,
    sourceModule: 'fee_collection',
    sourceId: transactionId,
    lines: [
      { accountId: FEE_PAYMENT_ACCOUNT[paymentMethod], accountName: paymentMethod === 'Cash' ? 'Cash on Hand' : 'MoMo Wallet', type: 'debit', amount: paid },
      { accountId: '1200', accountName: 'Accounts Receivable', type: 'credit', amount: paid },
    ],
    createdBy: recordedBy,
  });

  student.currentBalance = Math.round((owed - paid) * 100) / 100;
  dbUpdateStudent(student);

  const transactions = dbGetTransactions();
  const newTx: FeeTransaction = {
    transactionId,
    studentId,
    amountPaid: paid,
    paymentMethod,
    itemsPaidFor,
    timestamp: new Date().toISOString(),
    receiptNumber,
  };
  transactions.unshift(newTx); // Newest first
  saveList('sh_feeTransactions', transactions);
  return newTx;
};

/**
 * Change what a student owes (new fees billed, a discount or a correction) and post the change to
 * the books: more owed = debit Accounts Receivable, credit fee revenue; less owed = the reverse.
 */
export const dbSetStudentFeeBalance = (student: Student, newBalance: number, reason: string, by = 'Admin') => {
  const existing = dbGetStudent(student.studentId);
  const before = Math.round((existing?.currentBalance || 0) * 100) / 100;
  const after = Math.round(Number(newBalance) * 100) / 100;
  if (!Number.isFinite(after) || after < 0) throw new Error('The balance owed cannot be negative.');
  const delta = Math.round((after - before) * 100) / 100;
  if (Math.abs(delta) >= 0.01) {
    const billed = delta > 0;
    postJournalEntry({
      tenantId: dbGetCurrentTenantId(),
      date: new Date().toISOString().slice(0, 10),
      reference: `FEE-${student.studentId}-${Date.now().toString(36).toUpperCase()}`,
      description: `${billed ? 'Fees billed to' : 'Fee reduction for'} ${student.fullName}: ${reason}`,
      sourceModule: 'fee_collection',
      sourceId: student.studentId,
      lines: [
        { accountId: billed ? '1200' : '4100', accountName: billed ? 'Accounts Receivable' : 'Tuition & Academic Fee Revenue', type: 'debit', amount: Math.abs(delta) },
        { accountId: billed ? '4100' : '1200', accountName: billed ? 'Tuition & Academic Fee Revenue' : 'Accounts Receivable', type: 'credit', amount: Math.abs(delta) },
      ],
      createdBy: by,
    });
  }
  dbUpdateStudent({ ...student, currentBalance: after });
};

// LESSON PLANS
export const dbGetLessonPlans = (): LessonPlan[] => getList<LessonPlan>('sh_lessonPlans');
export const dbSaveLessonPlan = (plan: Omit<LessonPlan, 'planId'> & { planId?: string }) => {
  const plans = dbGetLessonPlans();
  const planId = plan.planId || `lp-${Date.now()}`;
  
  const finalPlan: LessonPlan = {
    ...plan,
    planId,
    status: plan.status || 'Draft'
  };
  
  const index = plans.findIndex(p => p.planId === planId);
  if (index !== -1) {
    plans[index] = finalPlan;
  } else {
    plans.push(finalPlan);
  }
  
  saveList('sh_lessonPlans', plans);
  return finalPlan;
};

// APPROVALS ENGINE
export const dbGetApprovals = (): ApprovalRequest[] => getList<ApprovalRequest>('sh_approvals');
export const dbSubmitGradeApproval = (subjectId: string, classId: string, teacherId: string, hodId: string) => {
  const approvals = dbGetApprovals();
  const grades = dbGetGrades().filter(g => g.subjectId === subjectId && g.status === 'Draft');
  
  // Mark these grades as Pending HOD Approval
  const allGrades = dbGetGrades();
  allGrades.forEach(g => {
    if (g.subjectId === subjectId && g.status === 'Draft') {
      g.status = 'Pending';
    }
  });
  saveList('sh_grades', allGrades);

  const newApproval: ApprovalRequest = {
    approvalId: `app-${Date.now()}`,
    type: 'Grade_Submission',
    submittedById: teacherId,
    submittedToId: hodId,
    status: 'Pending',
    dataSnapshot: { subjectId, classId, gradeCount: grades.length },
    timestamp: new Date().toISOString()
  };

  approvals.push(newApproval);
  saveList('sh_approvals', approvals);
  return newApproval;
};

export const dbSubmitLessonPlanApproval = (planId: string, teacherId: string, hodId: string) => {
  const approvals = dbGetApprovals();
  const plans = dbGetLessonPlans();
  const index = plans.findIndex(p => p.planId === planId);
  if (index !== -1) {
    plans[index].status = 'Pending';
    plans[index].submittedToId = hodId;
    saveList('sh_lessonPlans', plans);
  }

  const plan = plans[index];

  const newApproval: ApprovalRequest = {
    approvalId: `app-${Date.now()}`,
    type: 'Lesson_Plan',
    submittedById: teacherId,
    submittedToId: hodId,
    status: 'Pending',
    dataSnapshot: { planId, topic: plan.topic, strand: plan.strand },
    timestamp: new Date().toISOString()
  };

  approvals.push(newApproval);
  saveList('sh_approvals', approvals);
  return newApproval;
};

export const dbSubmitStudentEnrollmentApproval = (student: Student, submittedById: string) => {
  const approvals = dbGetApprovals();
  const newApproval: ApprovalRequest = {
    approvalId: `app-st-${Date.now()}`,
    type: 'Student_Enrollment',
    submittedById,
    submittedToId: 'u-head', // Headmaster approval
    status: 'Pending',
    dataSnapshot: student,
    timestamp: new Date().toISOString()
  };
  approvals.push(newApproval);
  saveList('sh_approvals', approvals);
  return newApproval;
};

export const dbSubmitStaffRegistrationApproval = (user: User, submittedById: string) => {
  const approvals = dbGetApprovals();
  const newApproval: ApprovalRequest = {
    approvalId: `app-stf-${Date.now()}`,
    type: 'Staff_Registration',
    submittedById,
    submittedToId: 'u-owner', // Owner approval
    status: 'Pending',
    dataSnapshot: user,
    timestamp: new Date().toISOString()
  };
  approvals.push(newApproval);
  saveList('sh_approvals', approvals);
  return newApproval;
};

export const dbApproveRequest = (approvalId: string) => {
  const approvals = dbGetApprovals();
  const index = approvals.findIndex(a => a.approvalId === approvalId);
  if (index === -1) return;

  const app = approvals[index];
  app.status = 'Approved';
  saveList('sh_approvals', approvals);

  if (app.type === 'Lesson_Plan') {
    const plans = dbGetLessonPlans();
    const pIndex = plans.findIndex(p => p.planId === app.dataSnapshot.planId);
    if (pIndex !== -1) {
      plans[pIndex].status = 'Approved';
      saveList('sh_lessonPlans', plans);
    }
  } else if (app.type === 'Grade_Submission') {
    const allGrades = dbGetGrades();
    allGrades.forEach(g => {
      if (g.subjectId === app.dataSnapshot.subjectId && g.status === 'Pending') {
        g.status = 'Approved';
      }
    });
    saveList('sh_grades', allGrades);
  } else if (app.type === 'Student_Enrollment') {
    // Enrol with nothing owed, then bill the opening balance so it reaches the books.
    const enrolled = app.dataSnapshot as Student;
    dbUpdateStudent({ ...enrolled, currentBalance: 0 });
    if (enrolled.currentBalance > 0) {
      dbSetStudentFeeBalance({ ...enrolled, currentBalance: 0 }, enrolled.currentBalance, 'opening balance at enrolment', 'Headmaster');
    }
  } else if (app.type === 'Staff_Registration') {
    dbUpdateUser({ ...app.dataSnapshot, isActive: true });
  }
};

export const dbRejectRequest = (approvalId: string, comments: string) => {
  const approvals = dbGetApprovals();
  const index = approvals.findIndex(a => a.approvalId === approvalId);
  if (index === -1) return;

  const app = approvals[index];
  app.status = 'Rejected';
  app.comments = comments;
  saveList('sh_approvals', approvals);

  if (app.type === 'Lesson_Plan') {
    const plans = dbGetLessonPlans();
    const pIndex = plans.findIndex(p => p.planId === app.dataSnapshot.planId);
    if (pIndex !== -1) {
      plans[pIndex].status = 'Draft';
      saveList('sh_lessonPlans', plans);
    }
  } else if (app.type === 'Grade_Submission') {
    const allGrades = dbGetGrades();
    allGrades.forEach(g => {
      if (g.subjectId === app.dataSnapshot.subjectId && g.status === 'Pending') {
        g.status = 'Draft';
      }
    });
    saveList('sh_grades', allGrades);
  }
};

// TASKS
export const dbGetTasks = (): Task[] => getList<Task>('sh_tasks');
export const dbSaveTask = (task: Task) => {
  const tasks = dbGetTasks();
  tasks.unshift(task);
  saveList('sh_tasks', tasks);
};
export const dbUpdateTaskStatus = (taskId: string, status: Task['status']) => {
  const tasks = dbGetTasks();
  const index = tasks.findIndex(t => t.taskId === taskId);
  if (index !== -1) {
    tasks[index].status = status;
    saveList('sh_tasks', tasks);
  }
};

// TIMETABLE ENGINE
export const dbGetTimetableSlots = (): TimetableSlot[] => getList<TimetableSlot>('sh_timetable');
export const dbSaveTimetableSlots = (slots: TimetableSlot[]) => saveList('sh_timetable', slots);

export const dbGenerateTimetable = (): TimetableSlot[] => {
  const subjects = dbGetSubjects();
  const classes = dbGetClasses();
  const teachers = dbGetUsers().filter(u => u.role === 'Teacher');

  const days: TimetableSlot['day'][] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const periods = [
    '08:00 AM - 09:00 AM',
    '09:00 AM - 10:00 AM',
    '10:30 AM - 11:30 AM',
    '11:30 AM - 12:30 PM'
  ];

  const generatedSlots: TimetableSlot[] = [];

  days.forEach((day, dayIndex) => {
    periods.forEach((period, periodIndex) => {
      classes.forEach((cls, classIndex) => {
        // Find subject & teacher for class
        const classSubjects = subjects.filter(s => s.classId === cls.classId);
        if (classSubjects.length === 0) return;

        const targetSubject = classSubjects[(periodIndex + classIndex) % classSubjects.length];
        const teacher = teachers.find(t => t.uid === targetSubject.teacherId || t.subjectId === targetSubject.subjectId) || teachers[0];

        if (!teacher) return;

        // Ensure teacher doesn't have an overlapping class at this day/period
        const hasOverlap = generatedSlots.some(
          s => s.day === day && s.period === period && s.teacherId === teacher.uid
        );

        if (!hasOverlap) {
          generatedSlots.push({
            slotId: `tt-gen-${dayIndex}-${periodIndex}-${cls.classId}`,
            day,
            period,
            classId: cls.classId,
            subjectId: targetSubject.subjectId,
            teacherId: teacher.uid
          });
        }
      });
    });
  });

  dbSaveTimetableSlots(generatedSlots);
  return generatedSlots;
};

// MESSAGES & ANNOUNCEMENTS
export const dbGetMessages = (): ChatMessage[] => getList<ChatMessage>('sh_messages');

export const dbSendMessage = async (msg: Omit<ChatMessage, 'id' | 'timestamp'>): Promise<ChatMessage> => {
  const messages = dbGetMessages();
  const newMsg: ChatMessage = {
    ...msg,
    id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    timestamp: new Date().toISOString()
  };
  messages.push(newMsg);
  saveList('sh_messages', messages);
  window.dispatchEvent(new Event('sh_data_updated'));

  // Try sync with Firestore silently
  try {
    const { addDoc, collection, serverTimestamp } = await import('firebase/firestore');
    await addDoc(collection(db, 'messages'), {
      senderId: msg.senderId,
      receiverId: msg.receiverId,
      content: msg.content,
      timestamp: serverTimestamp()
    });
  } catch (err) {
    console.warn('[dbSendMessage] Firestore sync skipped/failed, saved to local storage:', err);
  }

  return newMsg;
};

export const dbGetAnnouncements = (): Announcement[] => getList<Announcement>('sh_announcements');

export const dbPostAnnouncement = async (ann: Omit<Announcement, 'id' | 'timestamp'>): Promise<Announcement> => {
  const announcements = dbGetAnnouncements();
  const newAnn: Announcement = {
    ...ann,
    id: `ann-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    timestamp: new Date().toISOString()
  };
  announcements.unshift(newAnn);
  saveList('sh_announcements', announcements);
  window.dispatchEvent(new Event('sh_data_updated'));

  // Try sync with Firestore silently
  try {
    const { addDoc, collection, serverTimestamp } = await import('firebase/firestore');
    await addDoc(collection(db, 'announcements'), {
      content: ann.content,
      authorRole: ann.authorRole,
      authorName: ann.authorName || '',
      timestamp: serverTimestamp()
    });
  } catch (err) {
    console.warn('[dbPostAnnouncement] Firestore sync skipped/failed, saved to local storage:', err);
  }

  return newAnn;
};

// ==========================================================================
// STATUTORY PAYROLL & COMPENSATION DATABASE METHODS
// ==========================================================================

export const dbGetCompensationProfiles = (): StaffCompensationProfile[] => {
  return getList<StaffCompensationProfile>('sh_compensation_profiles');
};

export const dbGetCompensationProfile = (staffId: string): StaffCompensationProfile | undefined => {
  const profiles = dbGetCompensationProfiles();
  return profiles.find(p => p.staffId === staffId);
};

export const dbUpdateCompensationProfile = (updated: StaffCompensationProfile): void => {
  const profiles = dbGetCompensationProfiles();
  const idx = profiles.findIndex(p => p.id === updated.id || p.staffId === updated.staffId);
  if (idx !== -1) {
    profiles[idx] = { ...updated, updatedAt: new Date().toISOString() };
  } else {
    profiles.push({ ...updated, updatedAt: new Date().toISOString() });
  }
  saveList('sh_compensation_profiles', profiles);
  window.dispatchEvent(new Event('sh_data_updated'));
};

export const dbGetSalaryApprovalRequests = (): SalaryApprovalRequest[] => {
  return getList<SalaryApprovalRequest>('sh_salary_approvals');
};

export const dbSubmitSalaryApprovalRequest = (
  reqData: Omit<SalaryApprovalRequest, 'id' | 'createdAt' | 'status'>
): SalaryApprovalRequest => {
  const requests = dbGetSalaryApprovalRequests();
  const newReq: SalaryApprovalRequest = {
    ...reqData,
    id: `req-sal-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    status: 'Pending_Owner_Review',
    createdAt: new Date().toISOString()
  };
  requests.unshift(newReq);
  saveList('sh_salary_approvals', requests);
  window.dispatchEvent(new Event('sh_data_updated'));
  return newReq;
};

export const dbProcessSalaryApprovalRequest = (
  requestId: string,
  status: 'Approved_By_Owner' | 'Rejected_By_Owner',
  ownerId: string,
  ownerRemarks?: string
): void => {
  const requests = dbGetSalaryApprovalRequests();
  const targetReq = requests.find(r => r.id === requestId);
  if (!targetReq) return;

  targetReq.status = status;
  targetReq.ownerId = ownerId;
  targetReq.ownerRemarks = ownerRemarks || (status === 'Approved_By_Owner' ? 'Approved by Proprietor' : 'Declined by Proprietor');
  targetReq.actionedAt = new Date().toISOString();

  // If approved, dynamically update the Staff Compensation Profile!
  if (status === 'Approved_By_Owner') {
    const profiles = dbGetCompensationProfiles();
    const prof = profiles.find(p => p.id === targetReq.profileId || p.staffId === targetReq.staffId);
    if (prof) {
      prof.basicSalary = targetReq.proposedBase;
      if (targetReq.proposedAllowancesTaxable !== undefined) {
        prof.allowancesTaxable = targetReq.proposedAllowancesTaxable;
      }
      prof.updatedAt = new Date().toISOString();
      saveList('sh_compensation_profiles', profiles);
    }
  }

  saveList('sh_salary_approvals', requests);
  window.dispatchEvent(new Event('sh_data_updated'));
};

export const dbGetPayrollLedger = (staffId?: string): PayrollHistoricalLedgerItem[] => {
  const ledger = getList<PayrollHistoricalLedgerItem>('sh_payroll_ledger');
  if (staffId) {
    return ledger.filter(l => l.staffId === staffId);
  }
  return ledger;
};

/**
 * Runs the Ghana GRA & SSNIT Act 766 Statutory Payroll Calculation Engine
 * for all active staff profiles for a designated pay period.
 */
export const dbRunMonthlyPayrollEngine = (
  payPeriodMonthYear: string, // e.g. "2026-09"
  periodName: string          // e.g. "September 2026"
): { processedCount: number; totalGross: number; totalNet: number; totalSsnit: number; totalTax: number } => {
  const profiles = dbGetCompensationProfiles();
  const ledger = dbGetPayrollLedger();

  let totalGross = 0;
  let totalNet = 0;
  let totalSsnit = 0;
  let totalTax = 0;
  let processedCount = 0;

  profiles.forEach(prof => {
    // Calculate statutory compliance values
    const calc = calculateGhanaPayroll({
      basicSalary: prof.basicSalary,
      allowancesTaxable: prof.allowancesTaxable,
      allowancesNonTaxable: prof.allowancesNonTaxable,
      welfareDeductions: 50.00 // Standard staff welfare fund
    });

    totalGross += calc.grossSalary;
    totalNet += calc.netSalaryPayout;
    totalSsnit += calc.totalSsnitLiability;
    totalTax += calc.graPayeWithheld;
    processedCount++;

    const ledgerItemId = `pay-${payPeriodMonthYear}-${prof.staffId}`;
    const ledgerItem: PayrollHistoricalLedgerItem = {
      id: ledgerItemId,
      staffId: prof.staffId,
      staffName: prof.staffName,
      staffIdNumber: prof.staffIdNumber,
      role: prof.role,
      department: prof.department,
      graTin: prof.graTin,
      ssnitNumber: prof.ssnitNumber,
      bankName: prof.bankName,
      bankBranch: prof.bankBranch,
      accountNumber: prof.accountNumber,
      payPeriodMonthYear,
      periodName,
      basicSalarySnapshot: calc.basicSalary,
      taxableAllowancesSnapshot: calc.allowancesTaxable,
      nonTaxableAllowancesSnapshot: calc.allowancesNonTaxable,
      grossSalary: calc.grossSalary,
      deductionSsnitEmployee: calc.deductionSsnitEmployee,
      contributionSsnitEmployer: calc.contributionSsnitEmployer,
      graPayeWithheld: calc.graPayeWithheld,
      otherDeductionsWelfare: calc.otherDeductionsWelfare,
      netSalaryPayout: calc.netSalaryPayout,
      netPayout: calc.netSalaryPayout,
      generatedAt: new Date().toISOString(),
      isPublishedToStaff: true
    };

    // Upsert into immutable historical ledger
    const existingIdx = ledger.findIndex(l => l.staffId === prof.staffId && l.payPeriodMonthYear === payPeriodMonthYear);
    if (existingIdx !== -1) {
      ledger[existingIdx] = ledgerItem;
    } else {
      ledger.unshift(ledgerItem);
    }
  });

  saveList('sh_payroll_ledger', ledger);
  window.dispatchEvent(new Event('sh_data_updated'));

  return {
    processedCount,
    totalGross: Math.round(totalGross * 100) / 100,
    totalNet: Math.round(totalNet * 100) / 100,
    totalSsnit: Math.round(totalSsnit * 100) / 100,
    totalTax: Math.round(totalTax * 100) / 100
  };
};

// -----------------------------------------------------------------------
// UFE (UNIVERSAL FINANCE ENGINE) DATABASE ACCESSORS
// -----------------------------------------------------------------------

/** The school whose books are open: the signed-in school, or the sample school in demo mode. */
export function dbGetCurrentTenantId(): string {
  if (syncContext) return syncContext.schoolId;
  return DEMO_MODE ? DEFAULT_TENANT.tenantId : 'local_school';
}

export const dbGetTenant = (tenantId: string = dbGetCurrentTenantId()): Tenant => {
  const tenants = getList<Tenant>('sh_tenant', seed([DEFAULT_TENANT]));
  return tenants.find(t => t.tenantId === tenantId)
    || (DEMO_MODE ? DEFAULT_TENANT : { ...DEFAULT_TENANT, tenantId, name: 'My School', createdAt: new Date().toISOString() });
};

/** The school's accounts, or the standard Ghana chart with zero balances for a new school. */
const getStoredCOA = (tenantId: string): COAItem[] => {
  const list = getList<COAItem>('sh_chart_of_accounts', seed(STANDARD_GHANA_COA)).filter(i => i.tenantId === tenantId);
  if (list.length > 0) return list;
  const template = STANDARD_GHANA_COA.filter(i => i.tenantId === DEFAULT_TENANT.tenantId);
  return template.map(a => ({ ...a, tenantId, openingBalance: 0, currentBalance: 0, createdAt: new Date().toISOString() }));
};

/**
 * Chart of accounts with balances worked out from the journal (opening balance + every posted line,
 * reversals included). The journal is the single source of truth, so two devices posting at the
 * same time can never overwrite each other's totals.
 */
export const dbGetCOA = (tenantId: string = dbGetCurrentTenantId()): COAItem[] => {
  const accounts = getStoredCOA(tenantId);
  const deltas: Record<string, number> = {};
  const types = Object.fromEntries(accounts.map(a => [a.accountId, a.type]));
  getList<JournalEntry>('sh_journal_entries', seed(MOCK_JOURNAL_ENTRIES))
    .filter(e => e.tenantId === tenantId)
    .forEach(e => e.lines.forEach(l => {
      const t = types[l.accountId];
      if (!t) return;
      const debitNormal = t === 'Asset' || t === 'Expense';
      const signed = (l.type === 'debit') === debitNormal ? l.amount : -l.amount;
      deltas[l.accountId] = (deltas[l.accountId] || 0) + signed;
    }));
  return accounts.map(a => ({
    ...a,
    currentBalance: Number(((a.openingBalance || 0) + (deltas[a.accountId] || 0)).toFixed(2)),
  }));
};

/** Save account names/opening balances. Running balances are never stored (see dbGetCOA). */
export const dbSaveCOA = (tenantId: string, updatedCOA: COAItem[]): void => {
  const allCOA = getList<COAItem>('sh_chart_of_accounts', seed(STANDARD_GHANA_COA));
  const otherTenants = allCOA.filter(i => i.tenantId !== tenantId);
  const newFullList = [...otherTenants, ...updatedCOA.map(a => ({ ...a, currentBalance: a.openingBalance || 0 }))];
  saveList('sh_chart_of_accounts', newFullList);
  window.dispatchEvent(new Event('sh_data_updated'));
};

export const dbGetJournalEntries = (tenantId: string = dbGetCurrentTenantId()): JournalEntry[] => {
  const list = getList<JournalEntry>('sh_journal_entries', seed(MOCK_JOURNAL_ENTRIES));
  return list.filter(item => item.tenantId === tenantId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
};

export const dbSaveJournalEntry = (entry: JournalEntry): void => {
  const list = getList<JournalEntry>('sh_journal_entries', seed(MOCK_JOURNAL_ENTRIES));
  const idx = list.findIndex(e => e.entryId === entry.entryId);
  if (idx !== -1) {
    list[idx] = entry;
  } else {
    list.unshift(entry);
  }
  saveList('sh_journal_entries', list);
  window.dispatchEvent(new Event('sh_data_updated'));
};

export const dbGetInvoices = (tenantId: string = dbGetCurrentTenantId()): UFEInvoice[] => {
  const list = getList<UFEInvoice>('sh_ufe_invoices', seed(MOCK_INVOICES));
  return list.filter(item => item.tenantId === tenantId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
};

export const dbSaveInvoice = (invoice: UFEInvoice): void => {
  const list = getList<UFEInvoice>('sh_ufe_invoices', seed(MOCK_INVOICES));
  const idx = list.findIndex(i => i.invoiceId === invoice.invoiceId);
  if (idx !== -1) {
    list[idx] = invoice;
  } else {
    list.unshift(invoice);
  }
  saveList('sh_ufe_invoices', list);
  window.dispatchEvent(new Event('sh_data_updated'));
};

export const dbGetPayments = (tenantId: string = dbGetCurrentTenantId()): UFEPayment[] => {
  const list = getList<UFEPayment>('sh_ufe_payments', seed(MOCK_PAYMENTS));
  return list.filter(item => item.tenantId === tenantId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
};

export const dbSavePayment = (payment: UFEPayment): void => {
  const list = getList<UFEPayment>('sh_ufe_payments', seed(MOCK_PAYMENTS));
  const idx = list.findIndex(p => p.paymentId === payment.paymentId);
  if (idx !== -1) {
    list[idx] = payment;
  } else {
    list.unshift(payment);
  }
  saveList('sh_ufe_payments', list);
  window.dispatchEvent(new Event('sh_data_updated'));
};

export const dbGetExpenses = (tenantId: string = dbGetCurrentTenantId()): UFEExpense[] => {
  const list = getList<UFEExpense>('sh_ufe_expenses', seed(MOCK_EXPENSES));
  return list.filter(item => item.tenantId === tenantId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
};

export const dbSaveExpense = (expense: UFEExpense): void => {
  const list = getList<UFEExpense>('sh_ufe_expenses', seed(MOCK_EXPENSES));
  const idx = list.findIndex(e => e.expenseId === expense.expenseId);
  if (idx !== -1) {
    list[idx] = expense;
  } else {
    list.unshift(expense);
  }
  saveList('sh_ufe_expenses', list);
  window.dispatchEvent(new Event('sh_data_updated'));
};

export const dbGetSupplierBills = (tenantId: string = dbGetCurrentTenantId()): UFESupplierBill[] => {
  const list = getList<UFESupplierBill>('sh_supplier_bills', seed(MOCK_SUPPLIER_BILLS));
  return list.filter(item => item.tenantId === tenantId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
};

export const dbSaveSupplierBill = (bill: UFESupplierBill): void => {
  const list = getList<UFESupplierBill>('sh_supplier_bills', seed(MOCK_SUPPLIER_BILLS));
  const idx = list.findIndex(b => b.billId === bill.billId);
  if (idx !== -1) {
    list[idx] = bill;
  } else {
    list.unshift(bill);
  }
  saveList('sh_supplier_bills', list);
  window.dispatchEvent(new Event('sh_data_updated'));
};

export const dbGetFiscalPeriods = (tenantId: string = dbGetCurrentTenantId()): FiscalPeriod[] => {
  const list = getList<FiscalPeriod>('sh_fiscal_periods', seed(MOCK_FISCAL_PERIODS));
  return list.filter(item => item.tenantId === tenantId);
};

export const dbSaveFiscalPeriod = (period: FiscalPeriod): void => {
  const list = getList<FiscalPeriod>('sh_fiscal_periods', seed(MOCK_FISCAL_PERIODS));
  const idx = list.findIndex(p => p.periodId === period.periodId);
  if (idx !== -1) {
    list[idx] = period;
  } else {
    list.unshift(period);
  }
  saveList('sh_fiscal_periods', list);
  window.dispatchEvent(new Event('sh_data_updated'));
};

export const dbGetTaxRates = (tenantId: string = dbGetCurrentTenantId()): UFETaxRate[] => {
  const list = getList<UFETaxRate>('sh_tax_rates', MOCK_TAX_RATES);
  return list.filter(item => item.tenantId === tenantId);
};

export const dbGetAuditLogs = (tenantId: string = dbGetCurrentTenantId()): AuditLog[] => {
  const list = getList<AuditLog>('sh_ufe_audit_logs', seed(MOCK_AUDIT_LOGS));
  return list.filter(item => item.tenantId === tenantId).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
};

export const dbSaveAuditLog = (log: AuditLog): void => {
  const list = getList<AuditLog>('sh_ufe_audit_logs', seed(MOCK_AUDIT_LOGS));
  list.unshift(log);
  saveList('sh_ufe_audit_logs', list);
  window.dispatchEvent(new Event('sh_data_updated'));
};

