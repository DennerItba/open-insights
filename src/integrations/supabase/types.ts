export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          actor: string
          company_id: string | null
          created_at: string
          details: NonNullable<Json>
          entity: string
          entity_id: string | null
          id: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string
          company_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity: string
          entity_id?: string | null
          id?: never
          user_id?: string | null
        }
        Update: {
          action?: string
          actor?: string
          company_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity?: string
          entity_id?: string | null
          id?: never
          user_id?: string | null
        }
        Relationships: []
      }
      catalog_snapshots: {
        Row: {
          captured_at: string
          catalog: NonNullable<Json>
          company_id: string
          connector_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          captured_at?: string
          catalog: NonNullable<Json>
          company_id: string
          connector_id: string
          id?: string
        }
        Update: {
          captured_at?: string
          catalog?: NonNullable<Json>
          company_id?: string
          connector_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "catalog_snapshots_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catalog_snapshots_connector_id_fkey"
            columns: ["connector_id"]
            isOneToOne: false
            referencedRelation: "connectors"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          ansg_company_key: string | null
          cnpj: string | null
          created_at: string
          created_by: string
          id: string
          name: string
          production_writes_authorized_at: string | null
          production_writes_authorized_by: string | null
          regime: string
          uf: string | null
        }
        ComputedFields: never
        Insert: {
          ansg_company_key?: string | null
          cnpj?: string | null
          created_at?: string
          created_by?: string
          id?: string
          name: string
          production_writes_authorized_at?: string | null
          production_writes_authorized_by?: string | null
          regime?: string
          uf?: string | null
        }
        Update: {
          ansg_company_key?: string | null
          cnpj?: string | null
          created_at?: string
          created_by?: string
          id?: string
          name?: string
          production_writes_authorized_at?: string | null
          production_writes_authorized_by?: string | null
          regime?: string
          uf?: string | null
        }
        Relationships: []
      }
      connector_jobs: {
        Row: {
          claimed_at: string | null
          company_id: string
          connector_id: string
          created_at: string
          error: string | null
          finished_at: string | null
          id: string
          kind: string
          payload: NonNullable<Json>
          requested_by: string | null
          result: Json | null
          status: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          company_id: string
          connector_id: string
          created_at?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          kind: string
          payload?: NonNullable<Json>
          requested_by?: string | null
          result?: Json | null
          status?: string
        }
        Update: {
          claimed_at?: string | null
          company_id?: string
          connector_id?: string
          created_at?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          kind?: string
          payload?: NonNullable<Json>
          requested_by?: string | null
          result?: Json | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "connector_jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "connector_jobs_connector_id_fkey"
            columns: ["connector_id"]
            isOneToOne: false
            referencedRelation: "connectors"
            referencedColumns: ["id"]
          },
        ]
      }
      connectors: {
        Row: {
          agent_version: string | null
          company_id: string
          created_at: string
          created_by: string
          environment: string
          host_info: NonNullable<Json>
          id: string
          last_diagnostic: Json | null
          last_heartbeat_at: string | null
          name: string
          status: string
          token_hash: string
          token_prefix: string
          write_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          agent_version?: string | null
          company_id: string
          created_at?: string
          created_by?: string
          environment?: string
          host_info?: NonNullable<Json>
          id?: string
          last_diagnostic?: Json | null
          last_heartbeat_at?: string | null
          name: string
          status?: string
          token_hash: string
          token_prefix: string
          write_enabled?: boolean
        }
        Update: {
          agent_version?: string | null
          company_id?: string
          created_at?: string
          created_by?: string
          environment?: string
          host_info?: NonNullable<Json>
          id?: string
          last_diagnostic?: Json | null
          last_heartbeat_at?: string | null
          name?: string
          status?: string
          token_hash?: string
          token_prefix?: string
          write_enabled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "connectors_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      executions: {
        Row: {
          batch_size: number
          company_id: string
          connector_id: string
          created_at: string
          environment: string
          error: string | null
          finished_at: string | null
          id: string
          idempotency_key: string
          job_id: string | null
          kind: string
          plan: NonNullable<Json>
          proposal_id: string
          requested_by: string
          status: string
          summary: Json | null
        }
        ComputedFields: never
        Insert: {
          batch_size: number
          company_id: string
          connector_id: string
          created_at?: string
          environment: string
          error?: string | null
          finished_at?: string | null
          id?: string
          idempotency_key: string
          job_id?: string | null
          kind: string
          plan: NonNullable<Json>
          proposal_id: string
          requested_by: string
          status?: string
          summary?: Json | null
        }
        Update: {
          batch_size?: number
          company_id?: string
          connector_id?: string
          created_at?: string
          environment?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          idempotency_key?: string
          job_id?: string | null
          kind?: string
          plan?: NonNullable<Json>
          proposal_id?: string
          requested_by?: string
          status?: string
          summary?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "executions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "executions_connector_id_fkey"
            columns: ["connector_id"]
            isOneToOne: false
            referencedRelation: "connectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "executions_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "connector_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "executions_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "proposals"
            referencedColumns: ["id"]
          },
        ]
      }
      field_mappings: {
        Row: {
          column_name: string
          company_column: string | null
          company_id: string
          context_columns: NonNullable<Json>
          created_at: string
          created_by: string
          entity: string
          id: string
          logical_field: string
          pk_columns: string[]
          table_name: string
          table_schema: string
          updated_at_column: string | null
          writable: boolean
        }
        ComputedFields: never
        Insert: {
          column_name: string
          company_column?: string | null
          company_id: string
          context_columns?: NonNullable<Json>
          created_at?: string
          created_by?: string
          entity: string
          id?: string
          logical_field: string
          pk_columns: string[]
          table_name: string
          table_schema?: string
          updated_at_column?: string | null
          writable?: boolean
        }
        Update: {
          column_name?: string
          company_column?: string | null
          company_id?: string
          context_columns?: NonNullable<Json>
          created_at?: string
          created_by?: string
          entity?: string
          id?: string
          logical_field?: string
          pk_columns?: string[]
          table_name?: string
          table_schema?: string
          updated_at_column?: string | null
          writable?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "field_mappings_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      inconsistencies: {
        Row: {
          company_id: string
          context_id: string | null
          current_value: string | null
          detected_at: string
          expected_value: string | null
          id: string
          logical_field: string
          message: string
          product_id: string
          rule_id: string | null
          severity: string
          status: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          context_id?: string | null
          current_value?: string | null
          detected_at?: string
          expected_value?: string | null
          id?: string
          logical_field: string
          message: string
          product_id: string
          rule_id?: string | null
          severity?: string
          status?: string
        }
        Update: {
          company_id?: string
          context_id?: string | null
          current_value?: string | null
          detected_at?: string
          expected_value?: string | null
          id?: string
          logical_field?: string
          message?: string
          product_id?: string
          rule_id?: string | null
          severity?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "inconsistencies_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inconsistencies_context_id_fkey"
            columns: ["context_id"]
            isOneToOne: false
            referencedRelation: "product_tax_contexts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inconsistencies_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inconsistencies_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "tax_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      legal_documents: {
        Row: {
          company_id: string
          consulted_at: string
          content_excerpt: string | null
          content_hash: string | null
          created_at: string
          created_by: string
          id: string
          is_example: boolean
          published_at: string | null
          reference: string
          source_id: string | null
          title: string
          url: string | null
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          company_id: string
          consulted_at: string
          content_excerpt?: string | null
          content_hash?: string | null
          created_at?: string
          created_by?: string
          id?: string
          is_example?: boolean
          published_at?: string | null
          reference: string
          source_id?: string | null
          title: string
          url?: string | null
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          company_id?: string
          consulted_at?: string
          content_excerpt?: string | null
          content_hash?: string | null
          created_at?: string
          created_by?: string
          id?: string
          is_example?: boolean
          published_at?: string | null
          reference?: string
          source_id?: string | null
          title?: string
          url?: string | null
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "legal_documents_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "legal_documents_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "legal_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      legal_sources: {
        Row: {
          access_mode: string
          authority: string
          availability: string
          company_id: string
          created_at: string
          created_by: string
          id: string
          last_checked_at: string | null
          last_hash: string | null
          last_status: number | null
          name: string
          notes: string | null
          url: string | null
        }
        ComputedFields: never
        Insert: {
          access_mode?: string
          authority: string
          availability?: string
          company_id: string
          created_at?: string
          created_by?: string
          id?: string
          last_checked_at?: string | null
          last_hash?: string | null
          last_status?: number | null
          name: string
          notes?: string | null
          url?: string | null
        }
        Update: {
          access_mode?: string
          authority?: string
          availability?: string
          company_id?: string
          created_at?: string
          created_by?: string
          id?: string
          last_checked_at?: string | null
          last_hash?: string | null
          last_status?: number | null
          name?: string
          notes?: string | null
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "legal_sources_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      product_tax_contexts: {
        Row: {
          company_id: string
          context: NonNullable<Json>
          fiscal: NonNullable<Json>
          id: string
          product_id: string
          source_key: string
          source_pk: NonNullable<Json>
          synced_at: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          context?: NonNullable<Json>
          fiscal?: NonNullable<Json>
          id?: string
          product_id: string
          source_key: string
          source_pk: NonNullable<Json>
          synced_at?: string
        }
        Update: {
          company_id?: string
          context?: NonNullable<Json>
          fiscal?: NonNullable<Json>
          id?: string
          product_id?: string
          source_key?: string
          source_pk?: NonNullable<Json>
          synced_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_tax_contexts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_tax_contexts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          cest: string | null
          company_id: string
          description: string | null
          fiscal: NonNullable<Json>
          gtin: string | null
          id: string
          is_example: boolean
          ncm: string | null
          origem: string | null
          source_key: string
          source_pk: NonNullable<Json>
          synced_at: string
        }
        ComputedFields: never
        Insert: {
          cest?: string | null
          company_id: string
          description?: string | null
          fiscal?: NonNullable<Json>
          gtin?: string | null
          id?: string
          is_example?: boolean
          ncm?: string | null
          origem?: string | null
          source_key: string
          source_pk: NonNullable<Json>
          synced_at?: string
        }
        Update: {
          cest?: string | null
          company_id?: string
          description?: string | null
          fiscal?: NonNullable<Json>
          gtin?: string | null
          id?: string
          is_example?: boolean
          ncm?: string | null
          origem?: string | null
          source_key?: string
          source_pk?: NonNullable<Json>
          synced_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
        }
        Relationships: []
      }
      proposal_items: {
        Row: {
          backup_captured_at: string | null
          backup_value: string | null
          company_id: string
          context_id: string | null
          entity: string
          id: string
          inconsistency_id: string | null
          logical_field: string
          new_value: string | null
          old_value: string | null
          product_id: string
          proposal_id: string
          result_message: string | null
          rule_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          backup_captured_at?: string | null
          backup_value?: string | null
          company_id: string
          context_id?: string | null
          entity?: string
          id?: string
          inconsistency_id?: string | null
          logical_field: string
          new_value?: string | null
          old_value?: string | null
          product_id: string
          proposal_id: string
          result_message?: string | null
          rule_id?: string | null
          status?: string
        }
        Update: {
          backup_captured_at?: string | null
          backup_value?: string | null
          company_id?: string
          context_id?: string | null
          entity?: string
          id?: string
          inconsistency_id?: string | null
          logical_field?: string
          new_value?: string | null
          old_value?: string | null
          product_id?: string
          proposal_id?: string
          result_message?: string | null
          rule_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "proposal_items_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposal_items_context_id_fkey"
            columns: ["context_id"]
            isOneToOne: false
            referencedRelation: "product_tax_contexts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposal_items_inconsistency_id_fkey"
            columns: ["inconsistency_id"]
            isOneToOne: false
            referencedRelation: "inconsistencies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposal_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposal_items_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "proposals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposal_items_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "tax_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      proposals: {
        Row: {
          company_id: string
          created_at: string
          created_by: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          reason: string
          status: string
          submitted_at: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          reason: string
          status?: string
          submitted_at?: string | null
          title: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          reason?: string
          status?: string
          submitted_at?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "proposals_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      source_alerts: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          company_id: string
          created_at: string
          id: string
          kind: string
          message: string
          source_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          company_id: string
          created_at?: string
          id?: string
          kind: string
          message: string
          source_id: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          company_id?: string
          created_at?: string
          id?: string
          kind?: string
          message?: string
          source_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "source_alerts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "source_alerts_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "legal_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      sync_runs: {
        Row: {
          company_id: string
          connector_id: string | null
          cursor: Json | null
          finished_at: string | null
          id: string
          job_id: string | null
          rows_received: number
          started_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          connector_id?: string | null
          cursor?: Json | null
          finished_at?: string | null
          id?: string
          job_id?: string | null
          rows_received?: number
          started_at?: string
          status?: string
        }
        Update: {
          company_id?: string
          connector_id?: string | null
          cursor?: Json | null
          finished_at?: string | null
          id?: string
          job_id?: string | null
          rows_received?: number
          started_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "sync_runs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sync_runs_connector_id_fkey"
            columns: ["connector_id"]
            isOneToOne: false
            referencedRelation: "connectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sync_runs_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "connector_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_rules: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          code: string
          company_id: string
          consulted_at: string | null
          created_at: string
          created_by: string
          document_id: string | null
          id: string
          is_example: boolean
          justification: string
          outputs: NonNullable<Json>
          scope: NonNullable<Json>
          status: string
          tax: string
          title: string
          valid_from: string
          valid_to: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          code: string
          company_id: string
          consulted_at?: string | null
          created_at?: string
          created_by?: string
          document_id?: string | null
          id?: string
          is_example?: boolean
          justification: string
          outputs?: NonNullable<Json>
          scope?: NonNullable<Json>
          status?: string
          tax: string
          title: string
          valid_from: string
          valid_to?: string | null
          version?: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          code?: string
          company_id?: string
          consulted_at?: string | null
          created_at?: string
          created_by?: string
          document_id?: string | null
          id?: string
          is_example?: boolean
          justification?: string
          outputs?: NonNullable<Json>
          scope?: NonNullable<Json>
          status?: string
          tax?: string
          title?: string
          valid_from?: string
          valid_to?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "tax_rules_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tax_rules_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "legal_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          company_id: string
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      approve_rule: { Args: { _rule: string }; Returns: undefined }
      authorize_production_writes: {
        Args: { _company: string; _confirmation: string }
        Returns: undefined
      }
      create_company: {
        Args: { _cnpj: string; _name: string; _regime: string; _uf: string }
        Returns: string
      }
      create_connector: {
        Args: { _company: string; _environment: string; _name: string }
        Returns: Json
      }
      decide_proposal: {
        Args: { _approve: boolean; _note: string; _proposal: string }
        Returns: undefined
      }
      has_company_role: {
        Args: {
          _company: string
          _roles: Database["public"]["Enums"]["app_role"][]
        }
        Returns: boolean
      }
      load_example_data: { Args: { _company: string }; Returns: undefined }
      revoke_connector: { Args: { _connector: string }; Returns: undefined }
      revoke_rule: { Args: { _rule: string }; Returns: undefined }
      set_connector_write: {
        Args: { _confirmation: string; _connector: string; _enabled: boolean }
        Returns: undefined
      }
      set_member_role: {
        Args: {
          _company: string
          _email: string
          _grant: boolean
          _role: Database["public"]["Enums"]["app_role"]
        }
        Returns: undefined
      }
      submit_proposal: { Args: { _proposal: string }; Returns: undefined }
      user_company_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      verify_document: { Args: { _doc: string }; Returns: undefined }
    }
    Enums: {
      app_role: "admin" | "analista" | "aprovador" | "auditor"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "analista", "aprovador", "auditor"],
    },
  },
} as const
