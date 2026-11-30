// Shapes returned by the RPC catalog (API_AND_REALTIME_DESIGN §4). Money arrives as JSON numbers or numeric strings.
export type Money = number | string;
export type OrderStatus = 'new' | 'preparing' | 'ready' | 'picked_up' | 'cancelled';
export type BillStatus = 'open' | 'paid' | 'partially_paid' | 'due' | 'written_off' | 'void';
export type PaymentMethod = 'cash' | 'bkash' | 'nagad' | 'rocket' | 'card' | 'bank' | 'other';
export type AdjustmentReason = 'not_consumed' | 'wrong_entry' | 'customer_cancelled' | 'out_of_stock' | 'quality_issue' | 'other';
export type Stage = 'before_kitchen' | 'in_kitchen' | 'served';
export const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'bkash', 'nagad', 'rocket', 'card', 'bank', 'other'];

export type Customization = { key: string; bn: string; en: string };

export type OrderItem = {
  id: string; menu_item_id: string; item_name_bn: string | null; item_name_en: string | null;
  unit_price: Money | null; ordered_quantity: number; quantity: number; line_total: Money | null;
  customizations: Customization[]; note: string | null; changed_at: string | null;
};

export type Order = {
  id: string; order_no: number; status: OrderStatus; note: string | null; subtotal: Money | null;
  session_id: string; table_id: string; table_label: string; business_date: string;
  created_by: string; created_by_name: string; created_at: string;
  preparing_at: string | null; preparing_by_name: string | null; ready_at: string | null; ready_by_name: string | null;
  picked_up_at: string | null; picked_up_by: string | null; picked_up_by_name: string | null;
  cancelled_at: string | null; kitchen_changed_at: string | null;
  last_status_change_at: string | null; last_status_change_by: string | null;
  bill_id: string | null; bill_no: number | null;
  items: OrderItem[];
};

export type Adjustment = {
  id: string; order_id: string; order_item_id: string; item_name_bn: string | null; item_name_en: string | null; order_no: number;
  previous_quantity: number; new_quantity: number; reason: AdjustmentReason; reason_note: string | null; stage: Stage;
  context: 'order_edit' | 'billing'; approval_method: 'none' | 'owner_pin'; adjusted_by_name: string; created_at: string; unit_price: Money;
};

export type TableOverview = {
  table_id: string; label: string; sort_order: number;
  session: null | {
    id: string; opened_at: string; opened_by_name: string;
    orders: { new: number; preparing: number; ready: number; picked_up: number; total: number };
    unbilled_orders: number; running_total: Money; open_bills: number; has_due: boolean; outstanding_due: Money;
  };
};

export type Blocker = { code: 'SESSION_HAS_UNBILLED_ORDERS' | 'SESSION_HAS_OPEN_BILLS' | 'SESSION_HAS_KITCHEN_ORDERS'; count?: number; refs?: Array<{ bill_id?: string; bill_no?: number; order_id?: string; order_no?: number }> };

export type BillSummary = { id: string; bill_no: number; status: BillStatus; total_amount: Money; paid_amount: Money; due_amount: Money; created_at: string; created_by_name: string };

export type SessionDetail = {
  session: { id: string; status: 'open' | 'closed'; table_id: string; opened_at: string; opened_by_name: string; closed_at: string | null; closed_by_name: string | null; business_date: string };
  table: { id: string; label: string };
  orders: Order[];
  adjustments: Adjustment[];
  bills: BillSummary[];
  outstanding_due: Money;
  close_guard: { can_close: boolean; blockers: Blocker[] };
  server_now: string;
};

export type BillItem = {
  id: string; order_id: string | null; order_item_id: string | null; order_no: number | null; item_name_bn: string | null; item_name_en: string | null;
  unit_price: Money; ordered_quantity: number; billed_quantity: number; line_total: Money; customizations: Customization[]; note: string | null;
};
export type Payment = {
  id: string; kind: 'settlement' | 'due_collection'; amount: Money; method: PaymentMethod; amount_tendered: Money | null; change_given: Money | null;
  reference: string | null; remaining_due_after: Money; status: 'valid' | 'void'; collected_by: string; collected_by_name: string;
  collected_at: string; voided_at: string | null; voided_by_name: string | null; void_reason: string | null;
};
export type DueRecord = {
  id: string; bill_id: string; original_amount: Money; outstanding_amount: Money; written_off_amount: Money; reason: string; note: string | null;
  customer_name: string | null; customer_phone: string | null; status: 'open' | 'settled' | 'written_off'; created_at: string; created_by_name: string;
  written_off_at: string | null; written_off_by_name: string | null; write_off_reason: string | null;
};
export type Bill = {
  id: string; restaurant_id: string; bill_no: number; source: 'table' | 'direct'; session_id: string | null; table_id: string | null; table_label_snapshot: string | null;
  header_snapshot: { name: string; name_bn?: string | null; legal_name?: string; address: string; contact_phone: string; logo_path: string | null; footer_bn: string | null; footer_en: string | null };
  subtotal: Money; vat_percent: Money; vat_amount: Money; service_charge_percent: Money; service_charge_amount: Money; rounding_adjustment: Money;
  total_amount: Money; paid_amount: Money; written_off_amount: Money; due_amount: Money; status: BillStatus; business_date: string;
  created_at: string; created_by: string; created_by_name: string; settled_at: string | null; settled_by_name: string | null;
  voided_at: string | null; voided_by_name: string | null; void_reason: string | null;
};
export type TimelineEvent = { at: string; type: string; [k: string]: unknown };
export type BillDetail = {
  bill: Bill; original_total: Money; items: BillItem[];
  orders: Array<{ id: string; order_no: number; status: OrderStatus; created_by_name: string; created_at: string; picked_up_by_name: string | null; picked_up_at: string | null; preparing_at: string | null; ready_at: string | null; subtotal: Money }>;
  adjustments: Adjustment[]; payments: Payment[]; due: DueRecord | null;
  direct_sale: { description: string | null; customer_name: string | null; sold_at: string; recorded_by_name: string } | null;
  session: { id: string; status: string; opened_at: string; closed_at: string | null; opened_by_name: string; closed_by_name: string | null } | null;
  timeline: TimelineEvent[];
};

export type MenuCategory = { id: string; restaurant_id: string; name_bn: string | null; name_en: string | null; sort_order: number; is_visible: boolean; archived_at: string | null };
export type MenuItem = {
  id: string; restaurant_id: string; category_id: string; name_bn: string | null; name_en: string | null; description_bn: string | null; description_en: string | null;
  price: Money; image_path: string | null; image_thumb_path: string | null; is_available: boolean; sort_order: number; archived_at: string | null;
};
export type RestaurantTable = { id: string; restaurant_id: string; label: string; sort_order: number; is_active: boolean };
export type Settings = {
  restaurant_id: string; display_name_bn: string | null; display_name_en: string | null; tagline_bn: string | null; tagline_en: string | null;
  logo_path: string | null; cover_path: string | null; menu_template_key: string; default_ui_language: 'bn' | 'en' | 'bn_en'; numeral_style: 'latin' | 'bangla';
  business_day_start_hour: number; vat_percent: Money; service_charge_percent: Money; served_correction_policy: 'owner_pin' | 'reason_only';
  kitchen_late_minutes: number; customization_presets: Customization[]; receipt_footer_bn: string | null; receipt_footer_en: string | null;
  show_unavailable_on_public_menu: boolean;
};

export type SalesSummary = {
  from: string; to: string; current_business_date: string; billed_sales: Money; table_sales: Money; direct_sales: Money; bills: number; direct_bills: number;
  collected: Money; settlement_collections: Money; due_collections: Money; collected_by_method: Partial<Record<PaymentMethod, Money>>; new_dues: Money;
  written_off: Money; outstanding_dues: Money; open_dues_count: number; orders: number; cancelled_orders: number; occupied_tables: number; total_tables: number;
  open_bills: number; open_bills_amount: Money; corrections: number;
};
