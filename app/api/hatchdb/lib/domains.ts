/**
 * app/api/hatchdb/lib/domains.ts
 *
 * Domain metadata ported from Gemini_Hatch/core/schema_graph.py
 */

export const DOMAIN_MAP: Record<string, { label: string; emoji: string; tables: string[] }> = {
  vendors:      { label: 'Vendors & Marketplace',  emoji: '🏢', tables: ['vendors','vendor_listings','vendor_categories','vendor_listing_offers','vendor_listing_features','category_amenities','vendor_listing_media','products','sponsored_listings','vendor_settings','vendor_rank_profiles'] },
  events:       { label: 'Core Events & Planning', emoji: '📅', tables: ['events','event_locations','event_shortlists','event_product_services','event_service_orders','eos','eo_members','eo_settings','eo_vendor_reviews'] },
  rfqs:         { label: 'RFQs & Quotations',      emoji: '💌', tables: ['rfqs','rfq_vendors','rfq_logs','rfq_attachments','eo_rfq_grants','eo_rfq_grant_requests'] },
  rsvp:         { label: 'RSVP & Guest Journey',   emoji: '👥', tables: ['rsvp_projects','rsvp_templates','rsvp_contacts','rsvp_invites','rsvp_responses','rsvp_notifications','rsvp_links','rsvp_activity_logs','address_books'] },
  billing:      { label: 'Orders & Wallets',       emoji: '🛒', tables: ['orders','stripe_payments','credit_wallets','credit_ledger','points_wallets','points_ledger','discounts','taxes'] },
  ai_analytics: { label: 'AI & Analytics',         emoji: '🤖', tables: ['ai_chat_sessions','ai_chat_slots','ai_prompts','ai_query_history','ai_search_cache','ai_settings','listing_impressions','listing_clicks','vendor_listing_view_logs','listing_analytics_daily'] },
  system:       { label: 'Auth & System',          emoji: '⚙️', tables: ['users','roles','permissions','model_has_roles','role_has_permissions','personal_access_tokens','media','activity_log','failed_jobs','jobs','email_template_logs'] },
};

export const SEED_TABLE_META: Record<string, { rows: number; desc: string; cols: string[] }> = {
  vendors:           { rows: 91,   desc: 'Registered vendor business profiles',       cols: ['id','firebase_uid','parent_id','name','email','status','created_at','updated_at','deleted_at'] },
  vendor_listings:   { rows: 86,   desc: 'Marketplace venue and service listings',    cols: ['id','user_id','primary_category_id','title','slug','city','region','price_amount','status','created_at','updated_at'] },
  vendor_categories: { rows: 29,   desc: 'Taxonomy of venue and service types',       cols: ['id','name','pricing_unit','slug','parent_id','sort_order','created_at','updated_at'] },
  events:            { rows: 270,  desc: 'Event organizer event records',              cols: ['id','enquiry_no','user_id','event_type','title','start_at','end_at','guests','status','created_at','updated_at'] },
  rfqs:              { rows: 160,  desc: 'Request For Quotations',                    cols: ['id','event_id','user_id','title','status','estimated_budget','created_at','updated_at'] },
  rfq_vendors:       { rows: 329,  desc: 'Vendors invited to quote',                  cols: ['id','rfq_id','vendor_id','invite_status','quote_status','quote_amount','status','created_at','updated_at'] },
  rsvp_contacts:     { rows: 2306, desc: 'Guest list contacts',                       cols: ['id','rsvp_id','first_name','last_name','email','phone','group_tag','created_at','updated_at'] },
  orders:            { rows: 287,  desc: 'Customer booking orders',                   cols: ['id','order_no','user_id','product_id','total_amount','status','paid_at','created_at','updated_at'] },
  users:             { rows: 500,  desc: 'Platform user accounts',                    cols: ['id','firebase_uid','name','email','status','created_at','updated_at'] },
};

export function getTableDomain(tableName: string): string {
  for (const [domainId, domain] of Object.entries(DOMAIN_MAP)) {
    if (domain.tables.includes(tableName)) return domainId;
  }
  return 'other';
}
