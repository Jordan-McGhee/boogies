import "@/ops/ops.css"
import { lazy, Suspense, useEffect } from "react"
import { Navigate, Route, Routes } from "react-router-dom"
import { Toaster } from "@/ops/ui/sonner"
import { Spinner } from "@/ops/ui/spinner"
import { AuthProvider, useAuth } from "@/ops/lib/auth"
import { p } from "@/ops/lib/paths"
import Layout from "@/ops/Layout"
import Login, { NotOnTeam, SetPassword } from "@/ops/pages/Login"
import { ErrorBoundary } from "@/ops/components/ErrorBoundary"

const LogRestock = lazy(() => import("@/ops/pages/LogRestock"))
const PackPlanner = lazy(() => import("@/ops/pages/PackPlanner"))
const MyTrips = lazy(() => import("@/ops/pages/MyTrips"))
const TripDetail = lazy(() => import("@/ops/pages/TripDetail"))
const OwnerHome = lazy(() => import("@/ops/pages/OwnerHome"))
const LogStock = lazy(() => import("@/ops/pages/LogStock"))
const Stock = lazy(() => import("@/ops/pages/Stock"))
const Shopping = lazy(() => import("@/ops/pages/Shopping"))
const Accounts = lazy(() => import("@/ops/pages/accounts/AccountsList"))
const AccountPage = lazy(() => import("@/ops/pages/accounts/AccountPage"))
const Sales = lazy(() => import("@/ops/pages/accounts/Sales"))
const VenueStatements = lazy(() => import("@/ops/pages/accounts/VenueStatements"))
const StatementBuilder = lazy(() => import("@/ops/pages/accounts/StatementBuilder"))
const Requests = lazy(() => import("@/ops/pages/Requests"))
const ParLevels = lazy(() => import("@/ops/pages/ParLevels"))
const MoneyShell = lazy(() => import("@/ops/pages/money/parts"))
const MoneyOverview = lazy(() => import("@/ops/pages/money/Overview"))
const MoneyReceipts = lazy(() => import("@/ops/pages/money/Receipts"))
const MoneyLedger = lazy(() => import("@/ops/pages/money/Ledger"))
const MoneyBills = lazy(() => import("@/ops/pages/money/Bills"))
const MoneyPnl = lazy(() => import("@/ops/pages/money/Pnl"))
const MoneyTax = lazy(() => import("@/ops/pages/money/Tax"))
const MoneyStatements = lazy(() => import("@/ops/pages/money/Statements"))
const MoneyPlan = lazy(() => import("@/ops/pages/money/Plan"))
const Completed = lazy(() => import("@/ops/pages/Completed"))
const Connect = lazy(() => import("@/ops/pages/Connect"))
import Notifications from "@/ops/pages/Notifications"

function Loading() {
  return <div className="flex min-h-[50svh] items-center justify-center text-primary"><Spinner className="size-6" /></div>
}

function Gate() {
  const { loading, session, member, needsPassword } = useAuth()
  if (loading) return <div className="flex min-h-svh items-center justify-center bg-background text-primary"><Spinner className="size-7" /></div>
  if (!session) return <Login />
  if (needsPassword) return <SetPassword />
  if (!member) return <NotOnTeam />

  const owner = member.role === "owner"
  const home = p(owner ? "/home" : "/log")
  const ownerOnly = (el: React.ReactNode) => (owner ? el : <Navigate to={home} replace />)
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="connect" element={ownerOnly(<Connect />)} />
        <Route element={<Layout />}>
          <Route path="log" element={<LogRestock />} />
          <Route path="pack" element={<PackPlanner />} />
          <Route path="par" element={<ParLevels />} />
          <Route path="trips" element={<MyTrips />} />
          <Route path="trips/:id" element={<TripDetail />} />
          <Route path="home" element={ownerOnly(<OwnerHome />)} />
          <Route path="stock" element={ownerOnly(<Stock />)} />
          <Route path="stock/log" element={ownerOnly(<LogStock />)} />
          <Route path="shopping" element={ownerOnly(<Shopping />)} />
          <Route path="alerts" element={ownerOnly(<Notifications />)} />
          <Route path="completed" element={ownerOnly(<Completed />)} />
          <Route path="accounts" element={ownerOnly(<Accounts />)} />
          <Route path="accounts/sales" element={ownerOnly(<Sales />)} />
          <Route path="accounts/statements" element={ownerOnly(<VenueStatements />)} />
          <Route path="accounts/statements/:contractId/:month" element={ownerOnly(<StatementBuilder />)} />
          <Route path="accounts/:id" element={ownerOnly(<AccountPage />)} />
          <Route path="requests" element={ownerOnly(<Requests />)} />
          <Route path="money" element={ownerOnly(<MoneyShell />)}>
            <Route index element={<MoneyOverview />} />
            <Route path="plan" element={<MoneyPlan />} />
            <Route path="receipts" element={<MoneyReceipts />} />
            <Route path="ledger" element={<MoneyLedger />} />
            <Route path="bills" element={<MoneyBills />} />
            <Route path="pnl" element={<MoneyPnl />} />
            <Route path="tax" element={<MoneyTax />} />
            <Route path="statements" element={<MoneyStatements />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to={home} replace />} />
      </Routes>
    </Suspense>
  )
}

export default function OpsApp() {
  useEffect(() => { document.title = "BOOGIE'S OPS" }, [])
  return (
    <div className="ops-root min-h-svh bg-background font-sans text-foreground">
      <AuthProvider>
        <ErrorBoundary>
          <Gate />
        </ErrorBoundary>
        {/* Inside AuthProvider: toast contents can use the signed-in member. */}
        <Toaster position="top-center" richColors />
      </AuthProvider>
    </div>
  )
}
