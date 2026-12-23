export interface HotelProfile {
  hotel_name: string;
  location: string;
  phone: string;
  email: string;
  receptionist_name: string;
  currency: string;
  tax_rate: number;
  check_in_time: string;
  check_out_time: string;
  is_demo_data: boolean;
  demo_notice: string;
}

export interface AgentStatus {
  receptionist_name: string;
  hotel_name: string;
  llm_provider: string;
  llm_model: string;
  provider_configured: boolean;
  is_demo_data: boolean;
  available_tools: string[];
  graph_nodes: string[];
  message: string;
}

export interface Room {
  id: number;
  slug: string;
  name: string;
  category: string;
  short_summary: string;
  description: string;
  bed_config: string;
  max_guests: number;
  size_sqm: number;
  floor_range: string;
  view_type: string;
  base_rate_cents: number;
  base_rate_inr: number;
  total_units: number;
  amenities: string[];
  image_url: string;
  is_active: boolean;
}

export interface AvailabilityRoom {
  room_id: number;
  slug: string;
  name: string;
  category: string;
  view_type: string;
  bed_config: string;
  max_guests: number;
  size_sqm: number;
  image_url: string;
  available_units: number;
  total_units: number;
  avg_nightly_rate_cents: number;
  avg_nightly_rate_inr: number;
  nights: number;
  subtotal_cents: number;
  taxes_cents: number;
  total_cents: number;
  total_inr: number;
  available: boolean;
}

export interface AvailabilityResponse {
  check_in: string;
  check_out: string;
  nights: number;
  guests: number;
  tax_rate: number;
  currency: string;
  rooms: AvailabilityRoom[];
}

export interface Facility {
  id: number;
  slug: string;
  name: string;
  category: string;
  description: string;
  location: string;
  hours: string;
  access_policy: string;
  reservation_required: boolean;
  is_active: boolean;
  updated_at: string;
}

export interface Restaurant {
  id: number;
  slug: string;
  name: string;
  cuisine: string;
  description: string;
  location: string;
  breakfast_hours: string;
  lunch_hours: string;
  dinner_hours: string;
  dress_code: string;
  signature_dishes: string[];
  reservation_phone: string;
  is_active: boolean;
  updated_at: string;
}

export interface Reservation {
  id: number;
  confirmation_code: string;
  room_id: number;
  room_slug: string;
  room_name: string;
  guest_name: string;
  guest_email: string;
  guest_phone: string;
  check_in: string;
  check_out: string;
  nights: number;
  num_guests: number;
  nightly_rate_cents: number;
  subtotal_cents: number;
  taxes_cents: number;
  total_cents: number;
  total_inr: number;
  special_requests: string;
  status: "pending_review" | "confirmed" | "declined" | "cancelled";
  source: string;
  created_at: string;
  updated_at: string;
}

export interface GuestServiceRequest {
  id: number;
  ticket_code: string;
  room_number: string;
  guest_name: string;
  category: "room_service" | "housekeeping" | "maintenance" | "concierge" | "transport" | "amenities";
  details: string;
  priority: "normal" | "high" | "urgent";
  status: "open" | "in_progress" | "completed" | "cancelled";
  created_at: string;
  updated_at: string;
}

export interface EscalationTicket {
  id: number;
  escalation_code: string;
  conversation_id: string | null;
  guest_name: string;
  guest_contact: string;
  reason: string;
  summary: string;
  status: "open" | "assigned" | "resolved";
  assigned_to: string;
  created_at: string;
  updated_at: string;
}

export interface RoomBlock {
  id: number;
  room_id: number;
  room_name: string;
  date: string;
  blocked_units: number;
  override_rate_cents: number | null;
  note: string;
}

export interface ToolTraceEvent {
  tool_name: string;
  arguments: Record<string, unknown>;
  result_summary: string;
  duration_ms: number;
  status: "ok" | "error";
  data: unknown;
}

export interface PendingActionSummary {
  action_type: "create_reservation_request";
  room_slug: string;
  room_name: string;
  check_in: string;
  check_out: string;
  nights: number;
  num_guests: number;
  guest_name: string;
  guest_email: string;
  guest_phone: string;
  special_requests: string;
  estimated_total_inr: number;
}

export interface ChatResponse {
  conversation_id: string;
  reply: string;
  spoken_reply: string;
  route: string;
  status: "completed" | "awaiting_confirmation" | "escalated";
  provider: string;
  model: string;
  tool_calls: ToolTraceEvent[];
  pending_action: PendingActionSummary | null;
  suggested_followups: string[];
  nodes_visited: string[];
  timestamp: string;
}

export interface TranscriptMessage {
  id: string;
  role: "guest" | "assistant";
  content: string;
  inputMode: "voice" | "text";
  timestamp: string;
  route?: string;
  status?: "completed" | "awaiting_confirmation" | "escalated" | "error";
  toolCalls?: ToolTraceEvent[];
  nodesVisited?: string[];
  pendingAction?: PendingActionSummary | null;
  errorCode?: string;
}

export interface AdminProfile {
  id: number;
  email: string;
  full_name: string;
  role: string;
}

export interface AdminOverview {
  admin: string;
  room_types: number;
  total_inventory_units: number;
  pending_reservations: number;
  confirmed_reservations: number;
  open_service_requests: number;
  open_escalations: number;
}
