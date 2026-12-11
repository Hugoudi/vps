-- Migration: Add Asaas fields to Organization
-- Created: 2026-06-12

-- Add columns for Asaas payment gateway
ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "asaasCustomerId"     TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS "asaasSubscriptionId"   TEXT,
  ADD COLUMN IF NOT EXISTS "asaasPaymentId"      TEXT,
  ADD COLUMN IF NOT EXISTS "asaasInvoiceUrl"     TEXT;
