import { PlanId } from '../types/retail';

export interface PlanOption {
  id: PlanId;
  name: string;
  audience: string;
  monthlyEquivalent: number;
  annualPrice: number;
  detail: string;
}

export const PLAN_OPTIONS: PlanOption[] = [
  {
    id: 'trial',
    name: 'Trial 14 Hari',
    audience: 'Untuk uji coba awal',
    monthlyEquivalent: 0,
    annualPrice: 0,
    detail: '1 cabang · Eksplorasi fitur inti',
  },
  {
    id: 'starter',
    name: 'Starter',
    audience: 'Untuk UMKM & toko tunggal',
    monthlyEquivalent: 299000,
    annualPrice: 299000 * 12, // Rp3.588.000 / tahun
    detail: '1 cabang · POS & Produk',
  },
  {
    id: 'growth',
    name: 'Growth',
    audience: 'Untuk bisnis berkembang',
    monthlyEquivalent: 799000,
    annualPrice: 799000 * 12, // Rp9.588.000 / tahun
    detail: 'Hingga 5 cabang · Akuntansi & CRM',
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    audience: 'Untuk jaringan retail',
    monthlyEquivalent: 1999000,
    annualPrice: 1999000 * 12, // Rp23.988.000 / tahun
    detail: 'Cabang tak terbatas · Custom domain',
  },
];

export function getPlanOption(planId: PlanId): PlanOption {
  return PLAN_OPTIONS.find((p) => p.id === planId) || PLAN_OPTIONS[0];
}
