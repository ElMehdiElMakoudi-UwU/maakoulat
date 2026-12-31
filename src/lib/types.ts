export type SellerKind = "retail" | "traiteur";

export interface Seller {
  id: string;
  name: string;
  kind: SellerKind;
  base_salary?: number; // salaire de base mensuel (migration_payroll.sql)
  active: boolean;
  sort_order: number;
}

export interface Product {
  id: string;
  supplier_id: string | null;
  name: string;
  name_fr: string | null;
  category: string | null;
  unit: string | null;
  purchase_price: number;
  sale_price: number;
  traiteur_price: number | null;
  vat_rate: number;
  active: boolean;
  image_url: string | null;
  sort_order: number;
}

export interface Sale {
  id: string;
  product_id: string;
  seller_id: string;
  sale_date: string; // YYYY-MM-DD
  quantity: number;
  purchase_price: number;
  sale_price: number;
}

export interface InventoryCount {
  id: string;
  count_date: string; // YYYY-MM-DD
  product_id: string;
  quantity: number;
  unit_cost: number; // prix d'achat HT figé à la saisie
}

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  contact_name: string | null;
  notes: string | null;
  payment_terms_days: number; // délai de paiement par défaut (jours)
  vat_rate?: number | null; // TVA % sur ses paiements (migration_tva) ; null = non renseigné
  active: boolean;
  sort_order: number;
}

export interface SupplierPayment {
  id: string;
  supplier_id: string;
  pay_date: string;
  amount: number;
  note: string | null;
}

export type ChequeStatus = "pending" | "cashed" | "cancelled";

// Chèque remis à un fournisseur (migration_cheques.sql), souvent post-daté
export interface SupplierCheque {
  id: string;
  supplier_id: string;
  cheque_number: string | null;
  amount: number;
  issue_date: string;
  due_date: string; // date inscrite sur le chèque
  status: ChequeStatus;
  payment_id: string | null; // paiement fournisseur créé/rattaché quand le chèque est débité
  note: string | null;
  gcal_key?: string | null; // événement Google Agenda d'origine (migration_gcal.sql)
  created_at?: string;
}

export type LoanStatus = "active" | "closed";

export interface BankLoan {
  id: string;
  bank: string;
  label: string;
  principal: number;
  interest_rate: number; // taux annuel %
  monthly_payment: number;
  first_due_date: string; // date de la 1re échéance
  payment_day: number | null; // jour de prélèvement (1–31) ; null = jour de first_due_date
  duration_months: number;
  status: LoanStatus;
  note: string | null;
  created_at?: string;
}

export interface Charge {
  id: string;
  label: string;
  amount: number;
  month: string | null;
  active: boolean;
  sort_order: number;
  start_month?: string | null;
  end_month?: string | null;
}

export interface CommissionRate {
  category: string;
  rate: number; // % appliqué au CA HT des vendeurs retail
}

export type { BonusTier } from "@/lib/bonuses";

export interface SupplierInvoice {
  id: string;
  supplier_id: string;
  inv_date: string;
  due_date: string | null; // échéance ; null = inv_date + délai fournisseur
  amount: number;
  note: string | null;
  created_at?: string;
}

export type OrderStatus = "draft" | "sent" | "received";

export interface PurchaseOrder {
  id: string;
  bc_number: string | null;
  supplier_id: string | null;
  order_date: string; // YYYY-MM-DD
  vat_rate: number;
  status: OrderStatus;
  note: string | null;
  created_at?: string;
}

export interface PurchaseOrderItem {
  id: string;
  order_id: string;
  unit: string | null;
  designation: string;
  quantity: number;
  unit_price: number; // P.U. HT
  sort_order: number;
}

export interface Client {
  id: string;
  name: string;
  ice: string | null;
  if_num: string | null;
  rc: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  contact_name: string | null;
  wants_invoice: boolean;
  discount_rate: number; // % de remise sur le PU catalogue
  notes: string | null;
  active: boolean;
  sort_order: number;
  seller_id?: string | null; // vendeur qui suit ce client (migration_vendeurs.sql)
  opening_debt?: number | null; // null = pas encore saisie
}

export interface MonthlyVentilation {
  month: string;
  encaissement_total: number;
  auto_encaissement: boolean;
  note: string | null;
}

export interface VentilationTarget {
  id: string;
  month: string;
  client_id: string;
  target_ttc: number;
}

export type SalesInvoiceStatus = "draft" | "final";

export interface SalesInvoice {
  id: string;
  inv_number: number | null;
  month: string;
  client_id: string | null;
  client_name: string | null;
  client_ice: string | null;
  client_if: string | null;
  client_address: string | null;
  inv_date: string;
  target_ttc: number;
  discount_rate: number;
  status: SalesInvoiceStatus;
  note: string | null;
  created_at?: string;
}

export interface SalesInvoiceItem {
  id: string;
  invoice_id: string;
  product_id: string | null;
  designation: string;
  unit: string | null;
  quantity: number;
  unit_price: number;
  vat_rate: number;
  sort_order: number;
}

export interface BankStatement {
  id: string;
  filename: string | null;
  period_start: string | null;
  period_end: string | null;
  opening_balance: number;
  closing_balance: number;
  total_debit: number;
  total_credit: number;
  tx_count: number;
  imported_at: string;
}

export type BankDirection = "debit" | "credit";
export type BankTxKind = "encaissement" | "paiement_frs" | "apport" | "charge" | "autre";

export interface BankTransaction {
  id: string;
  statement_id: string | null;
  op_date: string; // YYYY-MM-DD
  value_date: string | null;
  label: string;
  op_ref: string | null;
  amount: number; // signé : négatif = débit
  direction: BankDirection;
  kind: BankTxKind;
  charge_cat: string | null;
  supplier_id: string | null;
  reconciled: boolean;
  payment_id: string | null;
  note: string | null;
  fingerprint: string;
  created_at?: string;
}

export interface MonthlySettings {
  month: string;
  ca_target: number;
  profit_target: number;
  opening_balance: number;
}

export interface SalesHistory {
  id: string;
  product_id: string;
  seller_kind: SellerKind;
  period_start: string; // YYYY-MM-DD
  period_end: string; // inclus ; = period_start pour une vente journalière
  quantity: number;
}

export type SeasonAutoKind = "ramadan" | "eid_adha" | "summer";

export interface DemandSeason {
  id: string;
  name: string;
  lead_days: number;
  auto_kind: SeasonAutoKind | null;
  sort_order: number;
}

export interface DemandSeasonPeriod {
  id: string;
  season_id: string;
  start_date: string;
  end_date: string;
}

export interface DemandCoefficient {
  id: string;
  season_id: string;
  product_id: string | null;
  category: string | null;
  seller_kind: SellerKind | null;
  coefficient: number;
}

// Flotte de véhicules (migration_fleet.sql)
export type FuelType = "diesel" | "essence";
export type VehicleStatus = "active" | "inactive";

export interface Vehicle {
  id: string;
  name: string;
  plate: string;
  model: string | null;
  year: number | null;
  fuel_type: FuelType;
  consumption_l100: number;
  mileage_km: number;
  driver: string | null;
  insurer: string | null;
  insurance_policy: string | null;
  insurance_expiry: string | null;
  insurance_cost: number; // prime annuelle
  vignette_expiry: string | null;
  vignette_cost: number; // annuel
  inspection_expiry: string | null; // visite technique
  onssa_number: string | null; // autorisation sanitaire ONSSA (annuelle)
  onssa_expiry: string | null;
  onssa_cost: number;
  status: VehicleStatus;
  note: string | null;
  created_at?: string;
}

export type VehicleLogKind = "fuel" | "oil" | "tires" | "brakes" | "repair" | "other";

export interface VehicleLog {
  id: string;
  vehicle_id: string;
  kind: VehicleLogKind;
  log_date: string;
  mileage_km: number | null;
  cost: number;
  liters: number | null;
  next_due_date: string | null;
  next_due_km: number | null;
  note: string | null;
  created_at?: string;
}
