import React from 'react'
import { Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AdminTicketDashboard } from '@/components/support/AdminTicketDashboard'
import { StaffDailyOpsStrip } from '@/components/support/StaffDailyOpsStrip'
import { useAuth } from '@/context/AuthContext'

/**
 * Staff ticket desk for admin/support. Lists tickets via RLS-backed getAllTickets
 * (owner/assignee/admin|support SELECT). Customers remain on /support.
 */
const SupportDeskPage: React.FC = () => {
  const { user, loading, isProfileResolved } = useAuth()
  const { t } = useTranslation('serviceCustomers') as unknown as { t: (key: string) => string }

  if (loading || (user && !isProfileResolved)) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
        Loading…
      </div>
    )
  }

  if (!user || (user.role !== 'admin' && user.role !== 'support')) {
    return <Navigate to="/support" replace />
  }

  return (
    <div className="container mx-auto px-4 py-6 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Support desk</h1>
          <p className="text-sm text-muted-foreground">
            Staff ticket queue — create and assign service jobs from each ticket.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <a
            href="/support/customers"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {t('title')}
          </a>
          <a
            href="/support/routines"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Service routine reviews
          </a>
        </div>
      </div>
      <StaffDailyOpsStrip />
      <AdminTicketDashboard
        currentUserId={user.id}
        userRole={user.role === 'support' ? 'support' : 'admin'}
      />
    </div>
  )
}

export default SupportDeskPage
