// Customer-safe quote selection: every `quotes` column except `internal_notes`.
// The FIX3 migration revokes `quotes.internal_notes` from `authenticated`, so any
// authenticated quote read or insert/update return must use this explicit list
// instead of `select('*')` (which would now fail with a permission error).
//
// Declared as a single string literal (`as const`) so PostgREST can statically
// infer the selected columns; a concatenated string would degrade to `string`
// and produce a GenericStringError type.
export const QUOTE_SAFE_COLUMNS =
  'id,quote_number,user_id,status,title,description,notes,subtotal,tax_amount,discount_amount,shipping_cost,total_amount,currency,valid_until,contact_info,shipping_address,delivery_timeline,payment_terms,created_at,updated_at,sent_at,accepted_at,contact_name,contact_email,contact_phone,company,project_description,urgency,delivery_location,special_requirements,related_service_ticket_id,machine_id,digital_twin_code,portal_reference' as const;
