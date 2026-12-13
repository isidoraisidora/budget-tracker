"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { getSupabaseClient } from "@/lib/supabase";

type Account = {
  id: string;
  name: string;
  type: "cash" | "card";
  balance: number;
};

type Category = "Food" | "Clothes" | "Coffee" | "Travelling" | "Other";
type Goal = {
  id: string;
  name: string;
  target: number;
  saved: number;
};
type Transaction = {
  id: string;
  type: "expense" | "deposit" | "withdrawal" | "payment" | "saving";
  amount: number;
  date: string;
  category?: Category;
  accountId: string;
  destinationAccountId?: string;
  goalId?: string;
  sourceLabel?: string;
  comment?: string;
  accountNameSnapshot?: string;
  destinationAccountNameSnapshot?: string;
};

const categories: Category[] = ["Food", "Clothes", "Coffee", "Travelling", "Other"];
const MODAL_CLOSE_DURATION_MS = 240;
const WEEK_DATE_FALLBACK = "2000-01-03";
const localDateString = (date: Date) => {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const shiftDate = (date: string, days: number) => {
  const shifted = new Date(`${date}T12:00:00`);
  shifted.setDate(shifted.getDate() + days);
  return localDateString(shifted);
};
const weekStartDate = (date: string) => {
  const selectedDate = new Date(`${date}T12:00:00`);
  selectedDate.setDate(selectedDate.getDate() - ((selectedDate.getDay() + 6) % 7));
  return localDateString(selectedDate);
};
const today = () => localDateString(new Date());
const daysBetween = (start: string, end: string) =>
  Math.floor((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
const money = (amount: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Please try again.";

export default function Home() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [activeUser, setActiveUser] = useState<string | null>(null);
  const [activeEmail, setActiveEmail] = useState("");
  const [accountCreatedDate, setAccountCreatedDate] = useState("");
  const [authMode, setAuthMode] = useState<"register" | "login">("register");
  const [authError, setAuthError] = useState("");
  const [authSuccess, setAuthSuccess] = useState("");
  const [dataError, setDataError] = useState("");
  const [syncError, setSyncError] = useState("");
  const [localDay, setLocalDay] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const saveQueue = useRef(Promise.resolve());
  const activeUserRef = useRef<string | null>(null);
  const modalCloseTimer = useRef<number | null>(null);
  const [modal, setModal] = useState<"transaction" | "account" | "goal" | "save" | "remove" | null>(null);
  const [isModalClosing, setIsModalClosing] = useState(false);
  const [activityDialogOpen, setActivityDialogOpen] = useState(false);
  const [selectedChartTransaction, setSelectedChartTransaction] = useState<Transaction | null>(null);
  const [selectedGoalId, setSelectedGoalId] = useState("");
  const [selectedGoalDetailId, setSelectedGoalDetailId] = useState("");
  const [transactionType, setTransactionType] = useState<"expense" | "deposit" | "withdrawal" | "payment">("expense");
  const [activeSection, setActiveSection] = useState<"overview" | "activity">("overview");
  const [selectedActivityMonth, setSelectedActivityMonth] = useState("");
  const [selectedActivityCategory, setSelectedActivityCategory] = useState<"all" | "uncategorized" | Category>("all");
  const [selectedStatisticsMonth, setSelectedStatisticsMonth] = useState("");
  const [selectedWeekDate, setSelectedWeekDate] = useState("");
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (!localDay) return;
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timeout = window.setTimeout(() => setLocalDay(today()), nextMidnight.getTime() - now.getTime());
    return () => window.clearTimeout(timeout);
  }, [localDay]);

  useEffect(() => {
    activeUserRef.current = activeUser;
  }, [activeUser]);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || isModalClosing) return;

      function closeWithAnimation(close: () => void) {
        event.preventDefault();
        setIsModalClosing(true);
        modalCloseTimer.current = window.setTimeout(() => {
          close();
          setIsModalClosing(false);
          modalCloseTimer.current = null;
        }, MODAL_CLOSE_DURATION_MS);
      }

      if (selectedGoalDetailId) {
        closeWithAnimation(() => setSelectedGoalDetailId(""));
      } else if (activityDialogOpen) {
        closeWithAnimation(() => setActivityDialogOpen(false));
      } else if (modal) {
        closeWithAnimation(() => setModal(null));
      } else if (selectedChartTransaction) {
        closeWithAnimation(() => setSelectedChartTransaction(null));
      }
    }

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [activityDialogOpen, isModalClosing, modal, selectedChartTransaction, selectedGoalDetailId]);

  useEffect(() => () => {
    if (modalCloseTimer.current !== null) window.clearTimeout(modalCloseTimer.current);
  }, []);

  useEffect(() => {
    let isMounted = true;
    let subscription: { unsubscribe: () => void } | undefined;
    void Promise.resolve().then(() => {
      if (!isMounted) return undefined;
      const supabase = getSupabaseClient();
      const authChange = supabase.auth.onAuthStateChange((_event, session) => {
        const nextUserId = session?.user.id ?? null;
        if (activeUserRef.current !== nextUserId) {
          setIsReady(false);
          activeUserRef.current = nextUserId;
        }
        setActiveUser(nextUserId);
        setActiveEmail(session?.user.email ?? "");
        setAccountCreatedDate(session?.user.created_at ? localDateString(new Date(session.user.created_at)) : today());
        setLocalDay(today());
        setAuthReady(true);
      });
      subscription = authChange.data.subscription;
      return supabase.auth.getSession();
    }).then((result) => {
      if (!result || !isMounted) return;
      const { data, error } = result;
      if (error) throw error;
      setActiveUser(data.session?.user.id ?? null);
      setActiveEmail(data.session?.user.email ?? "");
      setAccountCreatedDate(data.session?.user.created_at ? localDateString(new Date(data.session.user.created_at)) : today());
      setLocalDay(today());
      setAuthReady(true);
    }).catch((error: unknown) => {
      if (!isMounted) return;
      setAuthError(errorMessage(error));
      setAuthReady(true);
    });

    return () => {
      isMounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!authReady || !activeUser) return;
    let isMounted = true;

    async function loadBudget() {
      try {
        setDataError("");
        const supabase = getSupabaseClient();
        const [accountResult, goalResult, transactionResult] = await Promise.all([
          supabase.from("accounts").select("*").order("created_at"),
          supabase.from("goals").select("*").order("created_at"),
          supabase.from("transactions").select("*").order("date", { ascending: false }),
        ]);
        if (accountResult.error) throw accountResult.error;
        if (goalResult.error) throw goalResult.error;
        if (transactionResult.error) throw transactionResult.error;

        const savedAccounts: Account[] = accountResult.data.map((account) => ({
          id: account.id,
          name: account.name,
          type: account.type,
          balance: Number(account.balance),
        }));
        const savedGoals: Goal[] = goalResult.data.map((goal) => ({
          id: goal.id,
          name: goal.name,
          target: Number(goal.target),
          saved: Number(goal.saved),
        }));
        const savedTransactions: Transaction[] = transactionResult.data.map((transaction) => ({
          id: transaction.id,
          type: transaction.type,
          amount: Number(transaction.amount),
          date: transaction.date,
          ...(transaction.category ? { category: transaction.category } : {}),
          accountId: transaction.account_id ?? "",
          ...(transaction.destination_account_id ? { destinationAccountId: transaction.destination_account_id } : {}),
          ...(transaction.goal_id ? { goalId: transaction.goal_id } : {}),
          ...(transaction.source_label ? { sourceLabel: transaction.source_label } : {}),
          ...(transaction.comment ? { comment: transaction.comment } : {}),
          ...(transaction.account_name_snapshot ? { accountNameSnapshot: transaction.account_name_snapshot } : {}),
          ...(transaction.destination_account_name_snapshot
            ? { destinationAccountNameSnapshot: transaction.destination_account_name_snapshot }
            : {}),
        }));

        if (!isMounted) return;
        setAccounts(savedAccounts.length ? savedAccounts : [
          { id: crypto.randomUUID(), name: "Cash", type: "cash", balance: 0 },
        ]);
        setGoals(savedGoals);
        setTransactions(savedTransactions);
        setIsReady(true);
      } catch (error) {
        if (isMounted) setDataError(errorMessage(error));
      }
    }

    void loadBudget();
    return () => {
      isMounted = false;
    };
  }, [activeUser, authReady, loadAttempt]);

  useEffect(() => {
    if (!isReady || !activeUser) return;
    const timeout = window.setTimeout(() => {
      saveQueue.current = saveQueue.current.then(async () => {
        if (activeUserRef.current !== activeUser) return;
        const { error } = await getSupabaseClient().rpc("save_budget_state", {
          p_accounts: accounts,
          p_goals: goals,
          p_transactions: transactions.map((transaction) => ({
            id: transaction.id,
            type: transaction.type,
            amount: transaction.amount,
            date: transaction.date,
            category: transaction.category ?? null,
            account_id: transaction.accountId || null,
            destination_account_id: transaction.destinationAccountId ?? null,
            goal_id: transaction.goalId ?? null,
            source_label: transaction.sourceLabel ?? null,
            comment: transaction.comment ?? null,
            account_name_snapshot: transaction.accountNameSnapshot ?? null,
            destination_account_name_snapshot: transaction.destinationAccountNameSnapshot ?? null,
          })),
        });
        if (error) throw error;
        setSyncError("");
      }).catch((error: unknown) => {
        setSyncError(errorMessage(error));
      });
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [accounts, transactions, goals, isReady, activeUser, saveAttempt]);

  const currentDate = isReady ? localDay : "";
  const month = currentDate.slice(0, 7);
  const lastExpenseDate = transactions.reduce<string | null>((latestDate, transaction) =>
    transaction.type === "expense" && (!latestDate || transaction.date > latestDate)
      ? transaction.date
      : latestDate,
  null);
  const noSpendStreak = currentDate
    ? Math.max(0, daysBetween(lastExpenseDate ?? accountCreatedDate, currentDate))
    : 0;
  const expenseDates = Array.from(new Set(
    transactions
      .filter((transaction) => transaction.type === "expense" && /^\d{4}-\d{2}-\d{2}$/.test(transaction.date))
      .map((transaction) => transaction.date),
  )).sort();
  let longestNoSpendStreak = noSpendStreak;
  let previousExpenseDate = accountCreatedDate;
  for (const expenseDate of expenseDates) {
    if (previousExpenseDate && expenseDate <= currentDate) {
      longestNoSpendStreak = Math.max(longestNoSpendStreak, daysBetween(previousExpenseDate, expenseDate));
    }
    previousExpenseDate = expenseDate;
  }
  const monthTransactions = transactions.filter(
    (transaction) => transaction.type === "expense" && transaction.date.startsWith(month),
  );
  const spentThisMonth = monthTransactions.reduce((total, transaction) => total + transaction.amount, 0);
  const availableExpenseMonths = Array.from(new Set(
    transactions
      .filter((transaction) => transaction.type === "expense" && /^\d{4}-\d{2}-\d{2}$/.test(transaction.date))
      .map((transaction) => transaction.date.slice(0, 7)),
  ));
  const statisticsDefaultMonth = month || availableExpenseMonths[0] || "2000-01";
  if (!availableExpenseMonths.includes(statisticsDefaultMonth)) availableExpenseMonths.push(statisticsDefaultMonth);
  availableExpenseMonths.sort((first, second) => second.localeCompare(first));
  const statisticsMonth = selectedStatisticsMonth || statisticsDefaultMonth;
  const statisticsMonthTransactions = transactions.filter(
    (transaction) => transaction.type === "expense" && transaction.date.startsWith(statisticsMonth),
  );
  const statisticsMonthSpent = statisticsMonthTransactions.reduce((total, transaction) => total + transaction.amount, 0);
  const statisticsMonthDays = statisticsMonth
    ? new Date(Number(statisticsMonth.slice(0, 4)), Number(statisticsMonth.slice(5, 7)), 0).getDate()
    : 0;
  const dailyTransactions = new Map<string, Transaction[]>();
  statisticsMonthTransactions.forEach((transaction) => {
    const transactionsForDay = dailyTransactions.get(transaction.date) ?? [];
    transactionsForDay.push(transaction);
    dailyTransactions.set(transaction.date, transactionsForDay);
  });
  const dailySpending = Array.from({ length: statisticsMonthDays }, (_, index) => {
    const date = `${statisticsMonth}-${String(index + 1).padStart(2, "0")}`;
    const transactionsForDay = dailyTransactions.get(date) ?? [];
    return {
      day: index + 1,
      transactions: transactionsForDay,
      amount: transactionsForDay.reduce((total, transaction) => total + transaction.amount, 0),
    };
  });
  const statisticsCategoryTotals = categories
    .map((category) => ({
      category,
      amount: statisticsMonthTransactions
        .filter((transaction) => (transaction.category ?? "Other") === category)
        .reduce((total, transaction) => total + transaction.amount, 0),
    }))
    .filter(({ amount }) => amount > 0);
  const maximumDailySpending = Math.max(...dailySpending.map(({ amount }) => amount), 0);
  const spendingChartScale = maximumDailySpending > 0 ? maximumDailySpending * 1.12 : 1;
  const spendingChartTicks = [0, 1, 2, 3, 4];
  const spendingChartAxisMoney = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const totalBalance = accounts.reduce((total, account) => total + account.balance, 0);
  const categoryTotals = categories.map((category) => ({
      category,
      amount: monthTransactions
        .filter((transaction) => transaction.category === category)
        .reduce((total, transaction) => total + transaction.amount, 0),
    }));
  const maxCategoryAmount = Math.max(...categoryTotals.map((item) => item.amount), 1);
  const weekDate = selectedWeekDate || currentDate || WEEK_DATE_FALLBACK;
  const currentWeekStart = weekStartDate(currentDate || WEEK_DATE_FALLBACK);
  const selectedWeekStart = weekStartDate(weekDate);
  const selectedWeekEnd = shiftDate(selectedWeekStart, 6);
  const comparisonWeekStart = selectedWeekStart === currentWeekStart
    ? shiftDate(selectedWeekStart, -7)
    : currentWeekStart;
  const comparisonWeekEnd = shiftDate(comparisonWeekStart, 6);
  const selectedWeekTransactions = transactions.filter((transaction) =>
    transaction.type === "expense"
      && transaction.date >= selectedWeekStart
      && transaction.date <= selectedWeekEnd,
  );
  const comparisonWeekTransactions = transactions.filter((transaction) =>
    transaction.type === "expense"
      && transaction.date >= comparisonWeekStart
      && transaction.date <= comparisonWeekEnd,
  );
  const selectedWeekSpent = selectedWeekTransactions.reduce((total, transaction) => total + transaction.amount, 0);
  const comparisonWeekSpent = comparisonWeekTransactions.reduce((total, transaction) => total + transaction.amount, 0);
  const weeklySpendingDifference = selectedWeekSpent - comparisonWeekSpent;
  const weeklyComparisonLabel = selectedWeekStart === currentWeekStart ? "last week" : "current week";
  const weeklyCategoryTotals = categories.map((category) => ({
    category,
    amount: selectedWeekTransactions
      .filter((transaction) => (transaction.category ?? "Other") === category)
      .reduce((total, transaction) => total + transaction.amount, 0),
  }));
  const weekDateRange = `${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" })
    .format(new Date(`${selectedWeekStart}T12:00:00`))} – ${new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${selectedWeekEnd}T12:00:00`))}`;
  const cashAccounts = accounts.filter((account) => account.type === "cash");
  const cardAccounts = accounts.filter((account) => account.type === "card");
  const totalSaved = goals.reduce((total, goal) => total + goal.saved, 0);
  const recentTransactions = [...transactions].sort((first, second) =>
    `${second.date}${second.id}`.localeCompare(`${first.date}${first.id}`),
  ).slice(0, 6);
  const availableActivityMonths = Array.from(new Set([
    month,
    ...transactions
      .filter((transaction) => /^\d{4}-\d{2}-\d{2}$/.test(transaction.date))
      .map((transaction) => transaction.date.slice(0, 7)),
  ])).filter(Boolean).sort((first, second) => second.localeCompare(first));
  const activityMonth = selectedActivityMonth || month || availableActivityMonths[0] || "2000-01";
  const activityMonthTransactions = [...transactions]
    .filter((transaction) => transaction.date.startsWith(activityMonth))
    .sort((first, second) => `${second.date}${second.id}`.localeCompare(`${first.date}${first.id}`));
  const filteredActivityTransactions = activityMonthTransactions.filter((transaction) =>
    selectedActivityCategory === "all"
      || (selectedActivityCategory === "uncategorized"
        ? !transaction.category
        : transaction.category === selectedActivityCategory),
  );
  const selectedGoal = goals.find((goal) => goal.id === selectedGoalDetailId);
  const selectedGoalTransactions = selectedGoal
    ? transactions
      .filter((transaction) => transaction.goalId === selectedGoal.id)
      .sort((first, second) => `${second.date}${second.id}`.localeCompare(`${first.date}${first.id}`))
    : [];
  const selectedGoalAdded = selectedGoalTransactions
    .filter((transaction) => transaction.type === "saving")
    .reduce((total, transaction) => total + transaction.amount, 0);
  const selectedGoalRemoved = selectedGoalTransactions
    .filter((transaction) => transaction.type === "withdrawal")
    .reduce((total, transaction) => total + transaction.amount, 0);
  const accountName = (id: string, snapshot?: string) => accounts.find((account) => account.id === id)?.name ?? snapshot ?? "Account";

  function renderActivityRows(activityItems: Transaction[]) {
    return (
      <div className="activity-list">
        {activityItems.map((transaction) => {
          const isWithdrawal = transaction.type === "withdrawal";
          const isGoalWithdrawal = isWithdrawal && Boolean(transaction.goalId);
          const isPayment = transaction.type === "payment";
          const isSaving = transaction.type === "saving";
          const isDeposit = transaction.type === "deposit";
          const isCardTopUp = isPayment && !transaction.destinationAccountId;
          const isTransfer = (isWithdrawal && !isGoalWithdrawal) || (isPayment && !isCardTopUp);
          const transactionDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" })
            .format(new Date(`${transaction.date}T12:00:00`));
          return (
            <article className="activity-row" key={transaction.id}>
              <span className={`activity-icon ${isTransfer ? "transfer-icon" : isSaving || isDeposit || isCardTopUp ? "saving-icon" : `category-${transaction.category?.toLowerCase() ?? "other"}`}`}>
                {isGoalWithdrawal ? "−" : isTransfer ? "↗" : isSaving ? "✳" : isDeposit || isCardTopUp ? "+" : transaction.category?.slice(0, 1) ?? "O"}
              </span>
              <div className="activity-detail">
                <strong>{isGoalWithdrawal ? `Removed from: ${goals.find((goal) => goal.id === transaction.goalId)?.name ?? "Savings goal"}` : isWithdrawal ? "Cash withdrawal" : isPayment ? "Credit card payment" : isDeposit ? "Money added" : isSaving ? `Saved: ${goals.find((goal) => goal.id === transaction.goalId)?.name ?? "Savings goal"}` : transaction.category}</strong>
                <span>{isGoalWithdrawal
                  ? `Savings goal · ${transactionDate}`
                  : isTransfer
                  ? `${accountName(transaction.accountId, transaction.accountNameSnapshot)} to ${accountName(transaction.destinationAccountId ?? "", transaction.destinationAccountNameSnapshot)}`
                  : isSaving && transaction.sourceLabel ? transaction.sourceLabel
                  : `${accountName(transaction.accountId, transaction.accountNameSnapshot)} · ${transactionDate}`}</span>
                {transaction.comment && <span className="activity-comment" title={transaction.comment}>{transaction.comment}</span>}
              </div>
              <div className="activity-amount">
                <strong className={isTransfer ? "transfer-amount" : isSaving || isDeposit || isCardTopUp ? "saving-amount" : "expense-amount"}>{isSaving || isDeposit || isCardTopUp ? "+" : "−"}{money(transaction.amount)}</strong>
                <span>{isGoalWithdrawal ? "Removed" : isTransfer ? "Transfer" : isSaving ? "Saved" : isDeposit || isCardTopUp ? "Added" : "Expense"}</span>
              </div>
            </article>
          );
        })}
      </div>
    );
  }

  function removeAccount(account: Account) {
    if (account.type !== "card" || !window.confirm(`Remove ${account.name} from your accounts? Its balance will no longer count toward your total. Past activity will be kept.`)) return;
    setAccounts((current) => current.filter((item) => item.id !== account.id));
    setTransactions((current) => current.map((transaction) => ({
      ...transaction,
      accountNameSnapshot: transaction.accountId === account.id ? account.name : transaction.accountNameSnapshot,
      destinationAccountNameSnapshot: transaction.destinationAccountId === account.id
        ? account.name
        : transaction.destinationAccountNameSnapshot,
    })));
  }

  function removeGoal(goal: Goal) {
    const linkedTransactions = transactions.filter((transaction) => transaction.goalId === goal.id).length;
    if (!window.confirm(
      `Delete "${goal.name}"? This will permanently remove its ${money(goal.saved)} saved balance and ${linkedTransactions} linked ${linkedTransactions === 1 ? "transaction" : "transactions"}. This can't be undone.`,
    )) return;
    setGoals((current) => current.filter((item) => item.id !== goal.id));
    setTransactions((current) => current.filter((transaction) => transaction.goalId !== goal.id));
    setSelectedGoalDetailId((current) => current === goal.id ? "" : current);
  }

  function openModal(nextModal: "transaction" | "account" | "goal" | "save" | "remove", goalId?: string) {
    setFormError("");
    if (nextModal === "transaction") setTransactionType("expense");
    if (nextModal === "save" || nextModal === "remove") setSelectedGoalId(goalId ?? goals.find((goal) => goal.saved < goal.target)?.id ?? goals[0]?.id ?? "");
    setModal(nextModal);
  }

  async function handleAuthSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError("");
    setAuthSuccess("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    if (!email || password.length < 8) {
      setAuthError("Enter a valid email address and a password with at least 8 characters.");
      return;
    }

    try {
      const supabase = getSupabaseClient();
      if (authMode === "register") {
        const emailRedirectTo = process.env.NEXT_PUBLIC_SITE_URL
          ? new URL("/", process.env.NEXT_PUBLIC_SITE_URL).toString()
          : window.location.origin;
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo },
        });
        if (error) throw error;
        if (data.session && data.user) {
          setIsReady(false);
          setActiveUser(data.user.id);
          setActiveEmail(data.user.email ?? email);
          setAccountCreatedDate(localDateString(new Date(data.user.created_at)));
          setLocalDay(today());
        } else {
          setAuthMode("login");
          setAuthSuccess("Check your email to confirm your account, then log in.");
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        setIsReady(false);
        setActiveUser(data.user.id);
        setActiveEmail(data.user.email ?? email);
        setAccountCreatedDate(localDateString(new Date(data.user.created_at)));
        setLocalDay(today());
      }
    } catch (error) {
      setAuthError(errorMessage(error));
    }
  }

  async function logOut() {
    try {
      const { error } = await getSupabaseClient().auth.signOut();
      if (error) throw error;
      setIsReady(false);
      setActiveUser(null);
      setActiveEmail("");
      setAccountCreatedDate("");
      setLocalDay("");
    } catch (error) {
      setSyncError(errorMessage(error));
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const form = new FormData(event.currentTarget);

    if (modal === "account") {
      const name = String(form.get("name") ?? "").trim();
      const type = form.get("type") === "card" ? "card" : "cash";
      const balance = Number(form.get("balance"));
      if (!name) {
        setFormError("Give this account a name.");
        return;
      }
      if (!Number.isFinite(balance) || balance < 0) {
        setFormError("Enter a valid starting balance.");
        return;
      }
      setAccounts((current) => [...current, {
        id: crypto.randomUUID(),
        name,
        type,
        balance,
      }]);
      setModal(null);
      return;
    }

    if (modal === "goal") {
      const name = String(form.get("name") ?? "").trim();
      const target = Number(form.get("target"));
      if (!name || !Number.isFinite(target) || target <= 0) {
        setFormError("Add a name and a target greater than zero.");
        return;
      }
      setGoals((current) => [...current, { id: crypto.randomUUID(), name, target, saved: 0 }]);
      setModal(null);
      return;
    }

    const date = String(form.get("date") ?? today());
    const comment = String(form.get("comment") ?? "").trim();
    if (modal === "remove") {
      const goal = goals.find((item) => item.id === selectedGoalId);
      const amount = Number(form.get("amount"));
      if (!goal) {
        setFormError("Choose a savings goal.");
        return;
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        setFormError("Enter an amount greater than zero.");
        return;
      }
      if (amount > goal.saved) {
        setFormError("You can't remove more than this goal has saved.");
        return;
      }
      setGoals((current) => current.map((item) =>
        item.id === goal.id ? { ...item, saved: item.saved - amount } : item,
      ));
      setTransactions((current) => [{
        id: crypto.randomUUID(),
        type: "withdrawal",
        amount,
        date,
        accountId: "",
        goalId: goal.id,
        ...(comment ? { comment } : {}),
      }, ...current]);
      setModal(null);
      return;
    }

    const amount = Number(form.get("amount"));
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError("Enter an amount greater than zero.");
      return;
    }

    if (modal === "save") {
      const sourceId = String(form.get("sourceId") ?? "");
      const goalId = String(form.get("goalId") ?? "");
      const goal = goals.find((item) => item.id === goalId);
      const source = accounts.find((account) => account.id === sourceId);
      if (!goal || (sourceId !== "other" && !source)) {
        setFormError("Choose a savings goal and a source.");
        return;
      }
      if (amount > goal.target - goal.saved) {
        setFormError("That amount is more than this goal has left to save.");
        return;
      }
      if (source) {
        setAccounts((current) => current.map((account) =>
          account.id === source.id ? { ...account, balance: account.balance - amount } : account,
        ));
      }
      setGoals((current) => current.map((item) => item.id === goalId ? { ...item, saved: item.saved + amount } : item));
      setTransactions((current) => [{
        id: crypto.randomUUID(), type: "saving", amount, date, accountId: source?.id ?? "", goalId,
        sourceLabel: source ? undefined : "Other source",
        ...(comment ? { comment } : {}),
      }, ...current]);
      setModal(null);
      return;
    }

    if (transactionType === "deposit") {
      const accountId = String(form.get("accountId") ?? "");
      if (!accounts.some((account) => account.id === accountId)) {
        setFormError("Choose an account to add money to.");
        return;
      }
      setAccounts((current) => current.map((account) =>
        account.id === accountId ? { ...account, balance: account.balance + amount } : account,
      ));
      setTransactions((current) => [{
        id: crypto.randomUUID(), type: "deposit", amount, date, accountId,
        ...(comment ? { comment } : {}),
      }, ...current]);
      setModal(null);
      return;
    }

    if (transactionType === "withdrawal") {
      const accountId = String(form.get("accountId") ?? "");
      const destinationAccountId = cashAccounts[0]?.id ?? "";
      if (!cardAccounts.some((account) => account.id === accountId) || !destinationAccountId) {
        setFormError("Choose a credit card and add a cash account to receive this transfer.");
        return;
      }
      setAccounts((current) => current.map((account) => {
        if (account.id === accountId) return { ...account, balance: account.balance - amount };
        if (account.id === destinationAccountId) return { ...account, balance: account.balance + amount };
        return account;
      }));
      setTransactions((current) => [{
        id: crypto.randomUUID(), type: "withdrawal", amount, date, accountId, destinationAccountId,
        ...(comment ? { comment } : {}),
      }, ...current]);
      setModal(null);
      return;
    }

    if (transactionType === "payment") {
      const accountId = String(form.get("destinationAccountId") ?? "");
      if (!cardAccounts.some((account) => account.id === accountId)) {
        setFormError("Choose a credit card to add money to.");
        return;
      }
      setAccounts((current) => current.map((account) =>
        account.id === accountId ? { ...account, balance: account.balance + amount } : account,
      ));
      setTransactions((current) => [{
        id: crypto.randomUUID(), type: "payment", amount, date, accountId,
        ...(comment ? { comment } : {}),
      }, ...current]);
      setModal(null);
      return;
    } else {
      const accountId = String(form.get("accountId") ?? "");
      const category = String(form.get("category") ?? "Other") as Category;
      if (!accounts.some((account) => account.id === accountId)) {
        setFormError("Choose an account for this expense.");
        return;
      }
      setAccounts((current) => current.map((account) =>
        account.id === accountId ? { ...account, balance: account.balance - amount } : account,
      ));
      setTransactions((current) => [{
        id: crypto.randomUUID(), type: "expense", amount, date, category, accountId,
        ...(comment ? { comment } : {}),
      }, ...current]);
    }
    setModal(null);
  }

  const dateLabel = currentDate ? new Intl.DateTimeFormat("en-US", {
    weekday: "long", month: "long", day: "numeric",
  }).format(new Date(`${currentDate}T12:00:00`)) : "";

  if (!authReady) {
    return <main className="auth-shell"><div className="auth-loading">Opening your pocket...</div></main>;
  }

  if (!activeUser) {
    return (
      <main className="auth-shell">
        <div className="auth-decoration auth-decoration-one" />
        <div className="auth-decoration auth-decoration-two" />
        <section className="auth-panel">
          <a className="brand auth-brand" href="#" aria-label="Pocket home">
            <span className="brand-mark">p</span><span>pocket<span className="brand-period">.</span></span>
          </a>
          <p className="eyebrow">A LITTLE SPACE FOR YOUR MONEY</p>
          <h1>{authMode === "register" ? "Make money feel simple." : "Welcome back."}</h1>
          <p className="auth-copy">{authMode === "register" ? "Set up your personal pocket and start making plans." : "Your plans and balances are right where you left them."}</p>
          <form className="auth-form" onSubmit={handleAuthSubmit}>
            <label className="field-label">Email<input name="email" type="email" autoComplete="email" placeholder="you@example.com" required /></label>
            <label className="field-label">Password<input name="password" type="password" autoComplete={authMode === "register" ? "new-password" : "current-password"} placeholder="At least 8 characters" minLength={8} required /></label>
            {authError && <p className="form-error" role="alert">{authError}</p>}
            {authSuccess && <p className="auth-success" role="status">{authSuccess}</p>}
            <button type="submit" className="primary-button auth-submit">{authMode === "register" ? "Create my account" : "Log in"}<span>→</span></button>
          </form>
          <p className="auth-switch">{authMode === "register" ? "Already have an account?" : "New around here?"}{" "}
            <button onClick={() => { setAuthError(""); setAuthSuccess(""); setAuthMode(authMode === "register" ? "login" : "register"); }}>{authMode === "register" ? "Log in" : "Create an account"}</button>
          </p>
          <p className="auth-local-note"><span className="privacy-dot" />Your budget is securely synced to your Supabase database</p>
        </section>
      </main>
    );
  }

  if (!isReady) {
    return (
      <main className="auth-shell">
        <section className="auth-panel">
          {dataError
            ? <>
                <p className="form-error" role="alert">Could not load your budget: {dataError}</p>
                <button className="primary-button" onClick={() => { setDataError(""); setLoadAttempt((attempt) => attempt + 1); }}>Retry</button>
                <button className="cancel-button" onClick={logOut}>Log out</button>
              </>
            : <div className="auth-loading">Loading your budget...</div>}
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" aria-label="Pocket home">
          <span className="brand-mark">p</span>
          <span>pocket<span className="brand-period">.</span></span>
        </a>
        <div className="nav-label">WORKSPACE</div>
        <a className={`nav-link ${activeSection === "overview" ? "nav-link-active" : ""}`} href="#overview" onClick={() => setActiveSection("overview")}><span className="nav-dot" />Overview</a>
        <a className={`nav-link ${activeSection === "activity" ? "nav-link-active" : ""}`} href="#activity" onClick={() => setActiveSection("activity")}><span className="nav-dot" />Transactions</a>
        <div className="sidebar-rule" />
        <div className="sidebar-section-heading">
          <span>YOUR ACCOUNTS</span>
          <button className="icon-button small-plus" onClick={() => openModal("account")} aria-label="Add account" title="Add account">+</button>
        </div>
        <div className="sidebar-accounts">
          {accounts.map((account) => (
            <div className="sidebar-account" key={account.id}>
              <span className={`mini-account-icon ${account.type}`}>{account.type === "cash" ? "$" : "▤"}</span>
              <span className="sidebar-account-name">{account.name}</span>
              <span className="sidebar-account-balance">{money(account.balance)}</span>
            </div>
          ))}
          {accounts.length === 0 && <p className="sidebar-empty">No accounts yet</p>}
        </div>
        <button className="sidebar-add" onClick={() => openModal("account")}><span>+</span> Add an account</button>
        <div className="sidebar-bottom">
          <span className="privacy-dot" />
          <span>Signed in as <strong>{activeEmail}</strong></span>
          <button className="logout-button" onClick={logOut}>Log out</button>
        </div>
      </aside>

      <section className="main-area" id="overview">
        <header className="topbar">
          <div className="breadcrumb">Personal <span>/</span> Overview</div>
          <div className="topbar-right">
            <div className="topbar-date"><span className="date-indicator" />{dateLabel}</div>
            <button className="topbar-logout" onClick={logOut} aria-label={`Log out ${activeEmail}`}>Log out</button>
          </div>
        </header>
        {syncError && (
          <div className="sync-error" role="alert">
            Could not save your latest changes: {syncError}
            <button onClick={() => setSaveAttempt((attempt) => attempt + 1)}>Retry save</button>
          </div>
        )}

        <div className="dashboard-content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">YOUR FINANCES, AT A GLANCE</p>
              <h1>A little more in balance.</h1>
            </div>
            <button className="primary-button" onClick={() => openModal("transaction")}>
              <span className="button-plus">+</span> Add transaction
            </button>
          </div>

          <section className="summary-grid" aria-label="Financial summary">
            <article className="summary-card balance-card">
              <div className="summary-label">TOTAL BALANCE <span className="summary-mark green-mark">$</span></div>
              <div className="summary-value">{money(totalBalance)}</div>
              <div className="summary-note">{money(totalSaved)} tucked into goals (not included)</div>
            </article>
            <article className="summary-card spending-card">
              <div className="summary-label">SPENT THIS MONTH <span className="summary-mark blue-mark">↗</span></div>
              <div className="summary-value">{money(spentThisMonth)}</div>
              <div className="summary-note">{monthTransactions.length} {monthTransactions.length === 1 ? "transaction" : "transactions"} recorded</div>
            </article>
            <article className="summary-card account-summary-card">
              <div className="summary-label">ACCOUNT MIX <span className="summary-mark blue-mark">◌</span></div>
              <div className="account-mix">
                <div><span className="mix-dot cash-dot" />Cash <strong>{cashAccounts.length}</strong></div>
                <div><span className="mix-dot card-dot" />Credit cards <strong>{cardAccounts.length}</strong></div>
              </div>
              <button className="text-action" onClick={() => openModal("account")}>Manage accounts <span>→</span></button>
            </article>
          </section>

          <section className="section-block accounts-section" aria-labelledby="accounts-title">
            <div className="section-heading">
              <div><h2 id="accounts-title">Your accounts</h2><p>Balances, all in one place</p></div>
              <button className="quiet-button" onClick={() => openModal("account")}><span>+</span> Add account</button>
            </div>
            {accounts.length > 0 ? (
              <div className="account-grid">
                {accounts.map((account, index) => (
                  <article className={`account-card account-card-${account.type}`} key={account.id}>
                    <div className="account-card-top">
                      <span className={`account-emblem emblem-${account.type}`}>{account.type === "cash" ? "$" : "▤"}</span>
                      <span className="account-type-label">{account.type === "cash" ? "CASH" : "CREDIT CARD"}</span>
                      {account.type === "card" ? (
                        <button className="account-remove-button" onClick={() => removeAccount(account)} aria-label={`Remove ${account.name}`} title="Remove credit card">×</button>
                      ) : (
                        <span className={`account-status account-status-${index % 2}`} />
                      )}
                    </div>
                    <div className="account-name">{account.name}</div>
                    <div className="account-balance">{money(account.balance)}</div>
                    <div className="account-card-footer"><span>Current balance</span><span className="account-card-arrow">↗</span></div>
                  </article>
                ))}
                <button className="account-add-card" onClick={() => openModal("account")}>
                  <span className="add-card-plus">+</span><span>Add another account</span>
                </button>
              </div>
            ) : (
              <button className="empty-accounts" onClick={() => openModal("account")}>
                <span className="empty-plus">+</span><span><strong>Add your first account</strong><small>Start with cash or a credit card</small></span>
              </button>
            )}
          </section>

          <section className="section-block goals-section" aria-labelledby="goals-title">
            <div className="section-heading">
              <div><h2 id="goals-title">Little things you&apos;re saving for</h2><p>Make a plan, then watch it grow</p></div>
              <div className="goal-actions">
                {goals.length > 0 && <button className="quiet-button save-button" onClick={() => openModal("save")}><span>↗</span> Save money</button>}
                <button className="quiet-button" onClick={() => openModal("goal")}><span>+</span> New goal</button>
              </div>
            </div>
            {goals.length > 0 ? (
              <div className="goal-grid">
                {goals.map((goal, index) => {
                  const progress = Math.min((goal.saved / goal.target) * 100, 100);
                  return (
                    <article className={`goal-card goal-card-${index % 3}`} key={goal.id}>
                      <div className="goal-card-top">
                        <span>{Math.round(progress)}% there</span>
                        <button
                          className="goal-delete-button"
                          onClick={() => removeGoal(goal)}
                          aria-label={`Delete ${goal.name} goal`}
                          title="Delete goal"
                        >
                          ×
                        </button>
                      </div>
                      <button
                        className="goal-name-button"
                        onClick={() => setSelectedGoalDetailId(goal.id)}
                        aria-label={`View transactions for ${goal.name}`}
                        aria-haspopup="dialog"
                      >
                        {goal.name}
                      </button>
                      <div className="goal-progress-track"><span style={{ width: `${progress}%` }} /></div>
                      <div className="goal-amounts"><strong>{money(goal.saved)}</strong><span>of {money(goal.target)}</span></div>
                      <div className="goal-remaining">{money(Math.max(goal.target - goal.saved, 0))} left to reach goal</div>
                      <div className="goal-card-actions">
                        <button className="goal-save-link" onClick={() => openModal("save", goal.id)} disabled={progress >= 100}>
                          {progress >= 100 ? "Goal reached!" : "Add to this goal  →"}
                        </button>
                        {goal.saved > 0 && (
                          <button className="goal-save-link goal-remove-link" onClick={() => openModal("remove", goal.id)}>
                            Remove money
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty-goals"><span className="empty-goal-spark">✳</span><span><strong>Dreaming of something?</strong><small>Create a goal and give your savings a destination.</small></span><button className="text-action" onClick={() => openModal("goal")}>Make a goal <span>→</span></button></div>
            )}
          </section>

          <section className="no-spend-section" aria-labelledby="no-spend-title">
            <div className="no-spend-copy">
              <p className="eyebrow">A LITTLE PROGRESS, EVERY DAY</p>
              <h2 id="no-spend-title">No-spend streak</h2>
              <p>Only expenses reset your streak. Deposits, transfers, card payments, and savings are okay.</p>
              <p className="longest-streak">Longest streak so far: <strong>{longestNoSpendStreak}</strong> {longestNoSpendStreak === 1 ? "day" : "days"}</p>
            </div>
            <div className="no-spend-count" aria-label={`${noSpendStreak} days without spending`}>
              <strong>{noSpendStreak}</strong>
              <span>{noSpendStreak === 1 ? "day" : "days"}</span>
            </div>
          </section>

          <div className="lower-grid">
            <section className="section-block activity-section" id="activity" aria-labelledby="activity-title">
              <div className="section-heading activity-heading">
                <div>
                  <h2 id="activity-title">Recent activity</h2>
                  <p><button className="activity-all-link" onClick={() => setActivityDialogOpen(true)} aria-haspopup="dialog" aria-controls="activity-modal">Click here to see all transactions</button></p>
                </div>
                <button className="quiet-button" onClick={() => openModal("transaction")}><span>+</span> Add</button>
              </div>
              {recentTransactions.length > 0 ? (
                renderActivityRows(recentTransactions)
              ) : (
                <div className="empty-activity">
                  <span className="empty-activity-icon">↗</span>
                  <strong>No activity just yet</strong>
                  <span>Your spending will show up here.</span>
                  <button className="text-action" onClick={() => openModal("transaction")}>Add your first transaction <span>→</span></button>
                </div>
              )}
            </section>

              <div className="spending-column">
                <section className="section-block spending-section" aria-labelledby="spending-title">
                  <div className="section-heading spending-heading">
                    <div><h2 id="spending-title">Spending by category</h2><p>This month</p></div>
                    <span className="month-chip">{currentDate ? new Intl.DateTimeFormat("en-US", { month: "short" }).format(new Date(`${currentDate}T12:00:00`)) : ""}</span>
                  </div>
                  <div className="category-chart">
                    {categoryTotals.map(({ category, amount }) => (
                      <div className="category-row" key={category}>
                        <div className="category-row-label"><span className={`category-dot dot-${category.toLowerCase()}`} />{category}<strong>{money(amount)}</strong></div>
                        <div className="category-track"><span className={`category-fill fill-${category.toLowerCase()}`} style={{ width: `${amount ? Math.max((amount / maxCategoryAmount) * 100, 5) : 0}%` }} /></div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="section-block weekly-spending-section" aria-labelledby="weekly-spending-title">
                  <div className="weekly-spending-heading">
                    <div>
                      <h2 id="weekly-spending-title">Spending by week</h2>
                      <p>{weekDateRange}</p>
                    </div>
                    <label className="weekly-date-picker">
                      <span>Pick a date</span>
                      <input
                        type="date"
                        aria-label="Choose a date in the week to view"
                        value={weekDate}
                        onChange={(event) => setSelectedWeekDate(event.target.value)}
                      />
                    </label>
                  </div>
                  <div className="weekly-spending-summary">
                    <div className="weekly-total">
                      <span>Total spent</span>
                      <strong>{money(selectedWeekSpent)}</strong>
                    </div>
                    <div className={`weekly-difference ${weeklySpendingDifference > 0 ? "weekly-difference-up" : weeklySpendingDifference < 0 ? "weekly-difference-down" : ""}`}>
                      <span>{weeklySpendingDifference > 0 ? "More than" : weeklySpendingDifference < 0 ? "Less than" : "Same as"} {weeklyComparisonLabel}</span>
                      <strong>{weeklySpendingDifference > 0 ? "+" : weeklySpendingDifference < 0 ? "−" : ""}{money(Math.abs(weeklySpendingDifference))}</strong>
                    </div>
                  </div>
                  <div className="weekly-category-grid">
                    {weeklyCategoryTotals.map(({ category, amount }) => (
                      <div className="weekly-category-row" key={category}>
                        <span><i className={`category-dot dot-${category.toLowerCase()}`} />{category}</span>
                        <strong>{money(amount)}</strong>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
          </div>
          <section className="section-block statistics-section" aria-labelledby="statistics-title">
            <div className="section-heading statistics-heading">
              <div>
                <h2 id="statistics-title">Monthly spending</h2>
                <p>See how your expenses add up day by day</p>
              </div>
              <label className="statistics-month-picker">
                <span>Month</span>
                <select
                  aria-label="Choose a month to view"
                  value={statisticsMonth}
                  onChange={(event) => setSelectedStatisticsMonth(event.target.value)}
                >
                  {availableExpenseMonths.map((monthKey) => (
                    <option value={monthKey} key={monthKey}>
                      {new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" })
                        .format(new Date(`${monthKey}-01T12:00:00`))}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="statistics-summary">
              <div><span>Total spent</span><strong>{money(statisticsMonthSpent)}</strong></div>
              <div><span>Expenses</span><strong>{statisticsMonthTransactions.length}</strong></div>
            </div>
            <div className="statistics-chart">
              <svg
                viewBox="0 0 760 260"
                role="group"
                aria-label={`${new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" })
                  .format(new Date(`${statisticsMonth}-01T12:00:00`))} daily spending, totaling ${money(statisticsMonthSpent)}`}
              >
                {spendingChartTicks.map((tick) => {
                  const y = 20 + 190 - (tick / 4) * 190;
                  return (
                    <g key={tick}>
                      <line x1="58" x2="746" y1={y} y2={y} className="statistics-grid-line" />
                      <text x="49" y={y + 4} textAnchor="end" className="statistics-axis-label">
                        {spendingChartAxisMoney.format((spendingChartScale * tick) / 4)}
                      </text>
                    </g>
                  );
                })}
                {dailySpending.map(({ day, amount, transactions: dayTransactions }) => {
                  const step = 688 / statisticsMonthDays;
                  const barWidth = Math.min(16, step * 0.58);
                  const x = 58 + (day - 1) * step + (step - barWidth) / 2;
                  const showDayLabel = [1, 5, 10, 15, 20, 25, statisticsMonthDays].includes(day);
                  return (
                    <g key={day}>
                      {dayTransactions.map((transaction, transactionIndex) => {
                        const amountBefore = dayTransactions
                          .slice(0, transactionIndex)
                          .reduce((total, item) => total + item.amount, 0);
                        const segmentHeight = (transaction.amount / spendingChartScale) * 190;
                        const y = 210 - ((amountBefore + transaction.amount) / spendingChartScale) * 190;
                        const category = transaction.category ?? "Other";
                        const transactionDate = new Intl.DateTimeFormat("en-US", {
                          month: "long",
                          day: "numeric",
                          year: "numeric",
                        }).format(new Date(`${transaction.date}T12:00:00`));
                        return (
                          <rect
                            key={transaction.id}
                            x={x}
                            y={y}
                            width={barWidth}
                            height={segmentHeight}
                            rx="2"
                            className={`statistics-bar statistics-transaction-bar fill-${category.toLowerCase()}`}
                            role="button"
                            tabIndex={0}
                            aria-label={`${category} expense, ${money(transaction.amount)}, ${transactionDate}. Paid from ${accountName(transaction.accountId, transaction.accountNameSnapshot)}. Open transaction details`}
                            onClick={() => setSelectedChartTransaction(transaction)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                setSelectedChartTransaction(transaction);
                              }
                            }}
                          >
                            <title>{`${category} · ${money(transaction.amount)} · ${transactionDate}`}</title>
                          </rect>
                        );
                      })}
                      {showDayLabel && (
                        <text x={x + barWidth / 2} y="235" textAnchor="middle" className="statistics-axis-label">
                          {day}
                        </text>
                      )}
                      {amount > 0 && (
                        <title>{`Day ${day}: ${money(amount)}`}</title>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
            {statisticsCategoryTotals.length > 0 && (
              <div className="statistics-legend" aria-label="Spending by category">
                {statisticsCategoryTotals.map(({ category, amount }) => (
                  <div className="statistics-legend-item" key={category}>
                    <span className={`category-dot dot-${category.toLowerCase()}`} />
                    <span>{category}</span>
                    <strong>{money(amount)}</strong>
                  </div>
                ))}
              </div>
            )}
            {statisticsMonthTransactions.length === 0 && (
              <p className="statistics-empty">No expenses recorded for this month yet.</p>
            )}
          </section>
          <footer className="page-footer"><span>POCKET <i>·</i> YOUR MONEY, YOUR WAY</span><span>Balances update as you log activity</span></footer>
        </div>
      </section>

      {selectedChartTransaction && (
        <div className={`modal-backdrop ${isModalClosing ? "modal-backdrop-closing" : ""}`} onMouseDown={(event) => {
          if (!isModalClosing && event.target === event.currentTarget) setSelectedChartTransaction(null);
        }}>
          <section className="modal-panel transaction-detail-panel" role="dialog" aria-modal="true" aria-labelledby="transaction-detail-title">
            <div className="modal-heading">
              <div>
                <p className="eyebrow">TRANSACTION DETAILS</p>
                <h2 id="transaction-detail-title">{selectedChartTransaction.category ?? "Other"} expense</h2>
              </div>
              <button className="modal-close" onClick={() => setSelectedChartTransaction(null)} aria-label="Close transaction details">×</button>
            </div>
            <div className="transaction-detail-total">
              <span>Amount</span>
              <strong className="transaction-detail-amount">{money(selectedChartTransaction.amount)}</strong>
            </div>
            <dl className="transaction-detail-list">
              <div className="transaction-detail-date"><dt>Date</dt><dd>{new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(new Date(`${selectedChartTransaction.date}T12:00:00`))}</dd></div>
              <div><dt>Category</dt><dd>{selectedChartTransaction.category ?? "Other"}</dd></div>
              <div><dt>Paid from</dt><dd>{accountName(selectedChartTransaction.accountId, selectedChartTransaction.accountNameSnapshot)}</dd></div>
              {selectedChartTransaction.comment && <div><dt>Note</dt><dd>{selectedChartTransaction.comment}</dd></div>}
            </dl>
          </section>
        </div>
      )}

      {modal && (
        <div className={`modal-backdrop ${isModalClosing ? "modal-backdrop-closing" : ""}`} onMouseDown={(event) => {
          if (!isModalClosing && event.target === event.currentTarget) setModal(null);
        }}>
          <section className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <div className="modal-heading">
              <div>
                <p className="eyebrow">{modal === "account" ? "YOUR MONEY, ORGANIZED" : modal === "goal" || modal === "save" || modal === "remove" ? "SMALL STEPS, BIG PLANS" : "KEEP YOUR BALANCE CLOSE"}</p>
                <h2 id="modal-title">{modal === "account" ? "Add an account" : modal === "goal" ? "Make a savings goal" : modal === "save" ? "Add to your savings" : modal === "remove" ? "Remove saved money" : transactionType === "expense" ? "Add a transaction" : transactionType === "deposit" ? "Add money" : transactionType === "payment" ? "Pay a credit card" : "Move card money to cash"}</h2>
              </div>
              <button className="modal-close" onClick={() => setModal(null)} aria-label="Close dialog">×</button>
            </div>

            {modal === "transaction" && (
              <div className="mode-switch" role="group" aria-label="Transaction type">
                <button className={transactionType === "expense" ? "mode-active" : ""} onClick={() => { setTransactionType("expense"); setFormError(""); }}>Expense</button>
                <button className={transactionType === "deposit" ? "mode-active" : ""} onClick={() => { setTransactionType("deposit"); setFormError(""); }}>Add money</button>
                <button className={transactionType === "withdrawal" ? "mode-active" : ""} onClick={() => { setTransactionType("withdrawal"); setFormError(""); }}>Card to cash</button>
              </div>
            )}

            <form className="modal-form" onSubmit={handleSubmit}>
              {modal === "account" ? (
                <>
                  <label className="field-label">Account name<input name="name" placeholder="e.g. Everyday cash" autoFocus required /></label>
                  <label className="field-label">Account type<select name="type" defaultValue="cash"><option value="cash">Cash</option><option value="card">Credit card</option></select></label>
                  <label className="field-label">Current balance <span className="input-wrap"><span>$</span><input name="balance" type="number" min="0" step="0.01" defaultValue="0" required /></span></label>
                </>
              ) : modal === "goal" ? (
                <>
                  <label className="field-label">What are you saving for?<input name="name" placeholder="e.g. Weekend away" autoFocus required /></label>
                  <label className="field-label">Savings target <span className="input-wrap"><span>$</span><input name="target" type="number" min="0.01" step="0.01" placeholder="500.00" required /></span></label>
                </>
              ) : modal === "save" ? (
                <>
                  <label className="field-label">Savings goal<select name="goalId" defaultValue={selectedGoalId} required>{goals.map((goal) => <option value={goal.id} key={goal.id} disabled={goal.saved >= goal.target}>{goal.name} · {money(goal.target - goal.saved)} left</option>)}</select></label>
                  <label className="field-label">Amount <span className="input-wrap"><span>$</span><input name="amount" type="number" min="0.01" step="0.01" placeholder="0.00" autoFocus required /></span></label>
                  <label className="field-label">Add funds from<select name="sourceId" defaultValue={accounts[0]?.id ?? "other"} required>{accounts.map((account) => <option value={account.id} key={account.id}>{account.name} · {account.type === "cash" ? "Cash" : "Credit card"} · {money(account.balance)}</option>)}<option value="other">Other source</option></select></label>
                  <label className="field-label">Date<input name="date" type="date" defaultValue={currentDate} required /></label>
                  <label className="field-label">Comment (optional)<input name="comment" type="text" maxLength={200} placeholder="Add a note about this activity" /></label>
                </>
              ) : modal === "remove" ? (
                <>
                  <label className="field-label">Savings goal<input value={goals.find((goal) => goal.id === selectedGoalId)?.name ?? "Goal not found"} readOnly /></label>
                  <label className="field-label">Amount to remove <span className="input-wrap"><span>$</span><input name="amount" type="number" min="0.01" max={goals.find((goal) => goal.id === selectedGoalId)?.saved ?? 0} step="0.01" placeholder="0.00" autoFocus required /></span></label>
                  <label className="field-label">Date<input name="date" type="date" defaultValue={currentDate} required /></label>
                  <label className="field-label">Comment (optional)<input name="comment" type="text" maxLength={200} placeholder="Add a note about this activity" /></label>
                  <p className="transfer-note">This permanently removes money from the goal. It won&apos;t be added to cash, a card, or another account.</p>
                </>
              ) : (
                <>
                  <label className="field-label">Amount <span className="input-wrap"><span>$</span><input name="amount" type="number" min="0.01" step="0.01" placeholder="0.00" autoFocus required /></span></label>
                  <label className="field-label">Date<input name="date" type="date" defaultValue={currentDate} required /></label>
                  {transactionType === "expense" ? (
                    <>
                      <label className="field-label">Category<select name="category" defaultValue="Food">{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
                      <label className="field-label">Paid from<select name="accountId" defaultValue={accounts[0]?.id ?? ""} required>{accounts.map((account) => <option value={account.id} key={account.id}>{account.name} · {account.type === "cash" ? "Cash" : "Credit card"}</option>)}</select></label>
                    </>
                  ) : transactionType === "deposit" ? (
                    <label className="field-label">Add money to<select name="accountId" defaultValue={accounts[0]?.id ?? ""} required><option value="">Choose an account</option>{accounts.map((account) => <option value={account.id} key={account.id}>{account.name} · {account.type === "cash" ? "Cash" : "Credit card"}</option>)}</select></label>
                  ) : transactionType === "withdrawal" ? (
                    <label className="field-label">Withdraw from card<select key="withdrawal-card-source" name="accountId" defaultValue={cardAccounts[0]?.id ?? ""} required><option value="">Choose a credit card</option>{cardAccounts.map((account) => <option value={account.id} key={account.id}>{account.name}</option>)}</select></label>
                  ) : (
                    <label className="field-label">Add to credit card<select key={`destination-${transactionType}`} name="destinationAccountId" defaultValue={cardAccounts[0]?.id ?? ""} required><option value="">Choose a credit card</option>{cardAccounts.map((account) => <option value={account.id} key={account.id}>{account.name}</option>)}</select></label>
                  )}
                  <label className="field-label">Comment (optional)<input name="comment" type="text" maxLength={200} placeholder="Add a note about this activity" /></label>
                </>
              )}
              {formError && <p className="form-error" role="alert">{formError}</p>}
              <div className="modal-actions">
                <button type="button" className="cancel-button" onClick={() => setModal(null)}>Cancel</button>
                <button type="submit" className="primary-button">{modal === "account" ? "Save account" : modal === "goal" ? "Create goal" : modal === "save" ? "Save money" : modal === "remove" ? "Remove money" : transactionType === "expense" ? "Save transaction" : transactionType === "deposit" ? "Add money" : transactionType === "payment" ? "Pay card" : "Move to cash"}</button>
              </div>
            </form>
            {modal === "transaction" && (transactionType === "withdrawal" || transactionType === "payment") && (
              <p className="transfer-note">{transactionType === "payment" ? "The amount is added directly to the selected card; cash is unchanged." : cashAccounts[0] ? `The amount is added to ${cashAccounts[0].name} and deducted from the card balance.` : "Add a cash account to receive this transfer."}</p>
            )}
          </section>
        </div>
      )}

      {activityDialogOpen && (
        <div className={`modal-backdrop ${isModalClosing ? "modal-backdrop-closing" : ""}`} onMouseDown={(event) => {
          if (!isModalClosing && event.target === event.currentTarget) setActivityDialogOpen(false);
        }}>
          <section className="modal-panel activity-modal-panel" id="activity-modal" role="dialog" aria-modal="true" aria-labelledby="activity-modal-title">
            <div className="modal-heading">
              <div>
                <p className="eyebrow">YOUR MONEY, IN MOTION</p>
                <h2 id="activity-modal-title">Spending activity</h2>
              </div>
              <button className="modal-close" onClick={() => setActivityDialogOpen(false)} aria-label="Close activity history">×</button>
            </div>
            <div className="activity-modal-toolbar">
              <div className="activity-modal-summary">
                <strong>{new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date(`${activityMonth}-01T12:00:00`))}</strong>
                <span>{filteredActivityTransactions.length} {filteredActivityTransactions.length === 1 ? "activity" : "activities"}</span>
              </div>
              <div className="activity-modal-filters">
                <label className="activity-modal-filter">
                  <span>Month</span>
                  <select
                    aria-label="Filter activity by month"
                    value={activityMonth}
                    onChange={(event) => setSelectedActivityMonth(event.target.value)}
                  >
                    {availableActivityMonths.map((availableMonth) => (
                      <option value={availableMonth} key={availableMonth}>
                        {new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date(`${availableMonth}-01T12:00:00`))}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="activity-modal-filter">
                  <span>Category</span>
                  <select
                    aria-label="Filter activity by category"
                    value={selectedActivityCategory}
                    onChange={(event) => {
                      const value = event.target.value;
                      setSelectedActivityCategory(
                        value === "all" || value === "uncategorized"
                          ? value
                          : categories.find((category) => category === value) ?? "all",
                      );
                    }}
                  >
                    <option value="all">All categories</option>
                    {categories.map((category) => <option value={category} key={category}>{category}</option>)}
                    <option value="uncategorized">Uncategorized</option>
                  </select>
                </label>
              </div>
            </div>
            {filteredActivityTransactions.length > 0 ? (
              renderActivityRows(filteredActivityTransactions)
            ) : (
              <div className="empty-activity activity-modal-empty">
                <span className="empty-activity-icon">↗</span>
                <strong>{selectedActivityCategory === "all" ? "No activity this month" : `No ${selectedActivityCategory === "uncategorized" ? "uncategorized" : selectedActivityCategory} activity this month`}</strong>
                <span>Your spending and other activities will show up here.</span>
              </div>
            )}
          </section>
        </div>
      )}

      {selectedGoal && (
        <div className={`modal-backdrop ${isModalClosing ? "modal-backdrop-closing" : ""}`} onMouseDown={(event) => {
          if (!isModalClosing && event.target === event.currentTarget) setSelectedGoalDetailId("");
        }}>
          <section className="modal-panel activity-modal-panel goal-history-panel" role="dialog" aria-modal="true" aria-labelledby="goal-history-title">
            <div className="modal-heading">
              <div>
                <p className="eyebrow">YOUR SAVINGS, IN MOTION</p>
                <h2 id="goal-history-title">{selectedGoal.name}</h2>
              </div>
              <button className="modal-close" onClick={() => setSelectedGoalDetailId("")} aria-label="Close goal transactions">×</button>
            </div>
            <div className="goal-history-summary">
              <div><span>Added</span><strong>{money(selectedGoalAdded)}</strong></div>
              <div><span>Removed</span><strong>{money(selectedGoalRemoved)}</strong></div>
              <div><span>Current saved</span><strong>{money(selectedGoal.saved)}</strong></div>
            </div>
            {selectedGoalTransactions.length > 0 ? (
              renderActivityRows(selectedGoalTransactions)
            ) : (
              <div className="empty-activity activity-modal-empty">
                <span className="empty-activity-icon">✳</span>
                <strong>No transactions for this goal yet</strong>
                <span>Add money to the goal or remove saved money to see it here.</span>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
