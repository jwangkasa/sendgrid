/**
 * app/api/hatchdb/lib/domains.ts
 *
 * Domain metadata ported from Gemini_Hatch/core/schema_graph.py
 */

export const DOMAIN_MAP: Record<string, { label: string; emoji: string; tables: string[] }> = {
  vendors: {
    label: 'Vendors & Marketplace', emoji: '🏢',
    tables: [
      'vendors','vendor_listings','vendor_categories','vendor_listing_offers',
      'vendor_listing_features','category_amenities','category_descriptions',
      'vendor_listing_media','vendor_listing_videos','vendor_listing_brochures',
      'vendor_listing_usps','vendor_listing_amenities','vendor_listing_service_areas',
      'vendor_listing_mlp_categories','products','sponsored_listings',
      'vendor_settings','vendor_rank_profiles','vendor_ranking_criteria','vendor_ranking_rules',
      'vendor_search_vectors','vendor_invites','vendor_notifications','vendor_eo_feedback',
      'vendor_listing_view','vendor_listing_view_counts','vendor_listing_view_logs',
      'vendor_listing_entitlements','vendor_listing_entitlement_logs',
      'listing_impressions','listing_clicks','listing_analytics_daily','impression_transactions',
      'banners','banner_meta','negative_keywords',
    ],
  },
  events: {
    label: 'Core Events & Planning', emoji: '📅',
    tables: [
      'events','event_locations','event_shortlists','event_product_services','event_service_orders',
      'eos','eo_members','eo_settings','eo_vendor_reviews','eo_vendor_validations',
      'eo_tiers','eo_member_tiers','eo_tier_history','user_eo','favourites',
    ],
  },
  rfqs: {
    label: 'RFQs & Quotations', emoji: '💌',
    tables: [
      'rfqs','rfq_vendors','rfq_logs','rfq_attachments','eo_rfq_grants','eo_rfq_grant_requests',
    ],
  },
  rsvp: {
    label: 'RSVP & Guest Journey', emoji: '👥',
    tables: [
      'rsvp_projects','rsvp_templates','rsvp_template_categories',
      'rsvp_contacts','rsvp_invites','rsvp_responses','rsvp_notifications',
      'rsvp_links','rsvp_activity_logs','rsvp_assets','rsvp_invite_logs','rsvp_invite_queue',
      'rsvp_orders','rsvp_product_services',
      'rsvp_campaigns','rsvp_campaign_contacts','rsvp_campaign_sends',
      'address_books',
    ],
  },
  billing: {
    label: 'Orders & Wallets', emoji: '🛒',
    tables: [
      'orders','stripe_payments','stripe_webhook_events',
      'credit_wallets','credit_ledger','credit_lots','credit_usage_lots',
      'points_wallets','points_ledger','points_lots','points_usage_lots',
      'membership_orders','member_memberships','members','membership_history','membership_activity_log',
      'discounts','taxes','user_billing_addresses',
      'mlp_amount','mlp_audit_trail','mlp_categories','mlp_discount','mlp_pax',
      'xero_connections','xero_sync_logs',
      'promotions','promotion_dispatch_queue',
    ],
  },
  ai_analytics: {
    label: 'AI & Analytics', emoji: '🤖',
    tables: [
      'ai_chat_sessions','ai_chat_slots','ai_prompts','ai_query_history',
      'ai_search_cache','ai_settings','ai_feedback',
    ],
  },
  communications: {
    label: 'Comms & Notifications', emoji: '📨',
    tables: [
      'email_templates','email_template_logs',
      'edm_campaigns',
      'user_notifications','user_notification_emails','user_notification_flags',
      'account_notification_logs',
      'fcm_tokens','magic_login_tokens',
    ],
  },
  system: {
    label: 'Auth & System', emoji: '⚙️',
    tables: [
      'users','user_vendor',
      'roles','permissions','model_has_roles','model_has_permissions','role_has_permissions',
      'personal_access_tokens','password_reset_tokens',
      'media','media_cleanup_logs','activity_log',
      'api_keys','api_key_logs',
      'sessions','cache','cache_locks',
      'jobs','job_batches','failed_jobs',
      'import_batches','import_rows',
      'live_sync_id_map','logs','migrations',
    ],
  },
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
