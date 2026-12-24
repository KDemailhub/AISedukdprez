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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      access_requests: {
        Row: {
          address: string | null
          created_at: string
          designation: string | null
          email: string
          first_name: string
          id: string
          last_name: string
          mobile: string | null
          otp_attempts: number
          otp_expires_at: string | null
          otp_hash: string | null
          pin_code: string | null
          requester_ip: string | null
          reviewed_at: string | null
          reviewer_id: string | null
          reviewer_notes: string | null
          status: string
          updated_at: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          designation?: string | null
          email: string
          first_name: string
          id?: string
          last_name: string
          mobile?: string | null
          otp_attempts?: number
          otp_expires_at?: string | null
          otp_hash?: string | null
          pin_code?: string | null
          requester_ip?: string | null
          reviewed_at?: string | null
          reviewer_id?: string | null
          reviewer_notes?: string | null
          status?: string
          updated_at?: string
          verified_at?: string | null
        }
        Update: {
          address?: string | null
          created_at?: string
          designation?: string | null
          email?: string
          first_name?: string
          id?: string
          last_name?: string
          mobile?: string | null
          otp_attempts?: number
          otp_expires_at?: string | null
          otp_hash?: string | null
          pin_code?: string | null
          requester_ip?: string | null
          reviewed_at?: string | null
          reviewer_id?: string | null
          reviewer_notes?: string | null
          status?: string
          updated_at?: string
          verified_at?: string | null
        }
        Relationships: []
      }
      ai_prompt_presets: {
        Row: {
          admin_name: string | null
          created_at: string
          created_by: string | null
          id: string
          name: string
          prompt: string
          scope: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          prompt: string
          scope?: string
          updated_at?: string
        }
        Update: {
          admin_name?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          prompt?: string
          scope?: string
          updated_at?: string
        }
        Relationships: []
      }
      ai_usage: {
        Row: {
          count: number
          id: string
          month: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          id?: string
          month: string
          updated_at?: string
          user_id: string
        }
        Update: {
          count?: number
          id?: string
          month?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      album_media: {
        Row: {
          album_id: string
          created_at: string
          id: string
          media_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          album_id: string
          created_at?: string
          id?: string
          media_id: string
          sort_order?: number
        }
        Update: {
          album_id?: string
          created_at?: string
          id?: string
          media_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "album_media_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "albums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_media_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_items"
            referencedColumns: ["id"]
          },
        ]
      }
      album_tenants: {
        Row: {
          album_id: string
          created_at: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          album_id: string
          created_at?: string
          tenant_id: string
        }
        Update: {
          album_id?: string
          created_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "album_tenants_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "albums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_tenants_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      albums: {
        Row: {
          admin_name: string | null
          cover_media_id: string | null
          created_at: string
          description: string | null
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          cover_media_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_name?: string | null
          cover_media_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "albums_cover_media_id_fkey"
            columns: ["cover_media_id"]
            isOneToOne: false
            referencedRelation: "media_items"
            referencedColumns: ["id"]
          },
        ]
      }
      app_events: {
        Row: {
          admin_name: string | null
          created_at: string
          event_type: string
          id: string
          payload: Json | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          created_at?: string
          event_type: string
          id?: string
          payload?: Json | null
          user_id?: string | null
        }
        Update: {
          admin_name?: string | null
          created_at?: string
          event_type?: string
          id?: string
          payload?: Json | null
          user_id?: string | null
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          created_at: string
          details: Json | null
          id: string
          target_id: string | null
          target_type: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: Json | null
          id?: string
          target_id?: string | null
          target_type?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: Json | null
          id?: string
          target_id?: string | null
          target_type?: string | null
        }
        Relationships: []
      }
      canvas_elements: {
        Row: {
          admin_name: string | null
          course_id: string
          created_at: string
          depth: number
          height: number
          id: string
          kind: string
          label: string | null
          order_index: number
          rotation: number
          style: NonNullable<Json>
          updated_at: string
          width: number
          x: number
          y: number
          z: number
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          course_id: string
          created_at?: string
          depth?: number
          height?: number
          id?: string
          kind?: string
          label?: string | null
          order_index?: number
          rotation?: number
          style?: NonNullable<Json>
          updated_at?: string
          width?: number
          x?: number
          y?: number
          z?: number
        }
        Update: {
          admin_name?: string | null
          course_id?: string
          created_at?: string
          depth?: number
          height?: number
          id?: string
          kind?: string
          label?: string | null
          order_index?: number
          rotation?: number
          style?: NonNullable<Json>
          updated_at?: string
          width?: number
          x?: number
          y?: number
          z?: number
        }
        Relationships: [
          {
            foreignKeyName: "canvas_elements_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      client_errors: {
        Row: {
          created_at: string
          id: string
          message: string
          stack: string | null
          tenant_slug: string | null
          url: string | null
          user_agent: string | null
          user_email: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message: string
          stack?: string | null
          tenant_slug?: string | null
          url?: string | null
          user_agent?: string | null
          user_email?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          stack?: string | null
          tenant_slug?: string | null
          url?: string | null
          user_agent?: string | null
          user_email?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      course_canvases: {
        Row: {
          admin_name: string | null
          background_color: string | null
          background_fit: string
          background_url: string | null
          course_id: string
          created_at: string
          default_frame_bg: string | null
          default_frame_opacity: number
          default_transition_ms: number
          editor_pan_x: number
          editor_pan_y: number
          editor_rotation: number
          editor_zoom: number
          height: number
          id: string
          parallax_intensity: string
          updated_at: string
          width: number
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          background_color?: string | null
          background_fit?: string
          background_url?: string | null
          course_id: string
          created_at?: string
          default_frame_bg?: string | null
          default_frame_opacity?: number
          default_transition_ms?: number
          editor_pan_x?: number
          editor_pan_y?: number
          editor_rotation?: number
          editor_zoom?: number
          height?: number
          id?: string
          parallax_intensity?: string
          updated_at?: string
          width?: number
        }
        Update: {
          admin_name?: string | null
          background_color?: string | null
          background_fit?: string
          background_url?: string | null
          course_id?: string
          created_at?: string
          default_frame_bg?: string | null
          default_frame_opacity?: number
          default_transition_ms?: number
          editor_pan_x?: number
          editor_pan_y?: number
          editor_rotation?: number
          editor_zoom?: number
          height?: number
          id?: string
          parallax_intensity?: string
          updated_at?: string
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_canvases_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: true
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_kb_links: {
        Row: {
          course_id: string
          id: string
          kb_entry_id: string
          linked_at: string | null
          linked_by: string | null
        }
        ComputedFields: never
        Insert: {
          course_id: string
          id?: string
          kb_entry_id: string
          linked_at?: string | null
          linked_by?: string | null
        }
        Update: {
          course_id?: string
          id?: string
          kb_entry_id?: string
          linked_at?: string | null
          linked_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "course_kb_links_kb_entry_id_fkey"
            columns: ["kb_entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_resources"
            referencedColumns: ["id"]
          },
        ]
      }
      course_templates: {
        Row: {
          admin_name: string | null
          created_at: string | null
          created_by: string | null
          description: string | null
          id: string
          name: string
          template_data: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          template_data: NonNullable<Json>
        }
        Update: {
          admin_name?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          template_data?: NonNullable<Json>
        }
        Relationships: []
      }
      course_tenants: {
        Row: {
          course_id: string
          created_at: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          tenant_id: string
        }
        Update: {
          course_id?: string
          created_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_tenants_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_tenants_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          admin_name: string | null
          background_url: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          effects_intensity: string
          id: string
          is_deleted: boolean
          slide_format: string
          sort_order: number
          stage_theme: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          background_url?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          effects_intensity?: string
          id?: string
          is_deleted?: boolean
          slide_format?: string
          sort_order?: number
          stage_theme?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_name?: string | null
          background_url?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          effects_intensity?: string
          id?: string
          is_deleted?: boolean
          slide_format?: string
          sort_order?: number
          stage_theme?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      email_outbox: {
        Row: {
          attempts: number
          body_html: string | null
          created_at: string
          id: string
          last_error: string | null
          payload: NonNullable<Json>
          sent_at: string | null
          status: string
          subject: string | null
          template_key: string
          tenant_id: string | null
          to_email: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          body_html?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          payload?: NonNullable<Json>
          sent_at?: string | null
          status?: string
          subject?: string | null
          template_key: string
          tenant_id?: string | null
          to_email: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          body_html?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          payload?: NonNullable<Json>
          sent_at?: string | null
          status?: string
          subject?: string | null
          template_key?: string
          tenant_id?: string | null
          to_email?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_outbox_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      email_templates: {
        Row: {
          body_html: string
          body_text: string | null
          created_at: string
          enabled: boolean
          id: string
          placeholders: NonNullable<Json>
          subject: string
          template_key: string
          tenant_id: string | null
          trigger_event: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          body_html: string
          body_text?: string | null
          created_at?: string
          enabled?: boolean
          id?: string
          placeholders?: NonNullable<Json>
          subject: string
          template_key: string
          tenant_id?: string | null
          trigger_event: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body_html?: string
          body_text?: string | null
          created_at?: string
          enabled?: boolean
          id?: string
          placeholders?: NonNullable<Json>
          subject?: string
          template_key?: string
          tenant_id?: string | null
          trigger_event?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_templates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      free_frames: {
        Row: {
          admin_name: string | null
          background_color: string | null
          background_url: string | null
          course_id: string
          created_at: string
          depth: number
          height: number
          id: string
          label: string | null
          metadata: NonNullable<Json>
          opacity: number
          rotation: number
          updated_at: string
          width: number
          x: number
          y: number
          zoom: number
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          background_color?: string | null
          background_url?: string | null
          course_id: string
          created_at?: string
          depth?: number
          height?: number
          id?: string
          label?: string | null
          metadata?: NonNullable<Json>
          opacity?: number
          rotation?: number
          updated_at?: string
          width?: number
          x?: number
          y?: number
          zoom?: number
        }
        Update: {
          admin_name?: string | null
          background_color?: string | null
          background_url?: string | null
          course_id?: string
          created_at?: string
          depth?: number
          height?: number
          id?: string
          label?: string | null
          metadata?: NonNullable<Json>
          opacity?: number
          rotation?: number
          updated_at?: string
          width?: number
          x?: number
          y?: number
          zoom?: number
        }
        Relationships: [
          {
            foreignKeyName: "free_frames_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_resources: {
        Row: {
          admin_name: string | null
          course_id: string | null
          created_at: string
          created_by: string | null
          id: string
          link_url: string | null
          notes: string | null
          resource_id: string
          resource_type: string
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          course_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          link_url?: string | null
          notes?: string | null
          resource_id: string
          resource_type: string
        }
        Update: {
          admin_name?: string | null
          course_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          link_url?: string | null
          notes?: string | null
          resource_id?: string
          resource_type?: string
        }
        Relationships: []
      }
      media_folder_items: {
        Row: {
          created_at: string
          folder_id: string
          id: string
          media_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          folder_id: string
          id?: string
          media_id: string
        }
        Update: {
          created_at?: string
          folder_id?: string
          id?: string
          media_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_folder_items_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "media_folders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "media_folder_items_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_items"
            referencedColumns: ["id"]
          },
        ]
      }
      media_folders: {
        Row: {
          admin_name: string | null
          created_at: string
          id: string
          name: string
          parent_id: string | null
          sort_order: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          created_at?: string
          id?: string
          name: string
          parent_id?: string | null
          sort_order?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_name?: string | null
          created_at?: string
          id?: string
          name?: string
          parent_id?: string | null
          sort_order?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_folders_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "media_folders"
            referencedColumns: ["id"]
          },
        ]
      }
      media_items: {
        Row: {
          admin_name: string | null
          checksum: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          display_name: string
          duration_seconds: number | null
          file_missing: boolean
          file_missing_checked_at: string | null
          file_size: number | null
          height: number | null
          id: string
          is_deleted: boolean
          metadata: Json | null
          name: string
          poster_url: string | null
          public_url: string | null
          storage_path: string
          type: string
          updated_at: string
          user_id: string
          width: number | null
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          checksum?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          display_name: string
          duration_seconds?: number | null
          file_missing?: boolean
          file_missing_checked_at?: string | null
          file_size?: number | null
          height?: number | null
          id?: string
          is_deleted?: boolean
          metadata?: Json | null
          name: string
          poster_url?: string | null
          public_url?: string | null
          storage_path: string
          type: string
          updated_at?: string
          user_id: string
          width?: number | null
        }
        Update: {
          admin_name?: string | null
          checksum?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          display_name?: string
          duration_seconds?: number | null
          file_missing?: boolean
          file_missing_checked_at?: string | null
          file_size?: number | null
          height?: number | null
          id?: string
          is_deleted?: boolean
          metadata?: Json | null
          name?: string
          poster_url?: string | null
          public_url?: string | null
          storage_path?: string
          type?: string
          updated_at?: string
          user_id?: string
          width?: number | null
        }
        Relationships: []
      }
      media_items_url_backup_20260904: {
        Row: {
          captured_at: string | null
          id: string | null
          public_url: string | null
          storage_path: string | null
        }
        ComputedFields: never
        Insert: {
          captured_at?: string | null
          id?: string | null
          public_url?: string | null
          storage_path?: string | null
        }
        Update: {
          captured_at?: string | null
          id?: string | null
          public_url?: string | null
          storage_path?: string | null
        }
        Relationships: []
      }
      media_tags: {
        Row: {
          created_at: string
          id: string
          media_id: string
          tag: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          media_id: string
          tag: string
        }
        Update: {
          created_at?: string
          id?: string
          media_id?: string
          tag?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_tags_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_items"
            referencedColumns: ["id"]
          },
        ]
      }
      media_tenants: {
        Row: {
          created_at: string
          media_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          media_id: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          media_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_tenants_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "media_tenants_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      podcast_plays: {
        Row: {
          admin_name: string | null
          completed: boolean | null
          course_id: string
          created_at: string | null
          duration_seconds: number | null
          id: string
          played_by: string | null
          topic_id: string
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          completed?: boolean | null
          course_id: string
          created_at?: string | null
          duration_seconds?: number | null
          id?: string
          played_by?: string | null
          topic_id: string
        }
        Update: {
          admin_name?: string | null
          completed?: boolean | null
          course_id?: string
          created_at?: string | null
          duration_seconds?: number | null
          id?: string
          played_by?: string | null
          topic_id?: string
        }
        Relationships: []
      }
      presentation_steps: {
        Row: {
          admin_name: string | null
          course_id: string
          created_at: string
          enter_transition: string
          hidden: boolean
          hold_ms: number
          id: string
          kind: string
          label: string | null
          ref_id: string
          step_index: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          course_id: string
          created_at?: string
          enter_transition?: string
          hidden?: boolean
          hold_ms?: number
          id?: string
          kind: string
          label?: string | null
          ref_id: string
          step_index?: number
          updated_at?: string
        }
        Update: {
          admin_name?: string | null
          course_id?: string
          created_at?: string
          enter_transition?: string
          hidden?: boolean
          hold_ms?: number
          id?: string
          kind?: string
          label?: string | null
          ref_id?: string
          step_index?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "presentation_steps_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      presentation_steps_backup_20260904: {
        Row: {
          admin_name: string | null
          course_id: string | null
          created_at: string | null
          enter_transition: string | null
          hidden: boolean | null
          hold_ms: number | null
          id: string | null
          kind: string | null
          label: string | null
          ref_id: string | null
          step_index: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          course_id?: string | null
          created_at?: string | null
          enter_transition?: string | null
          hidden?: boolean | null
          hold_ms?: number | null
          id?: string | null
          kind?: string | null
          label?: string | null
          ref_id?: string | null
          step_index?: number | null
          updated_at?: string | null
        }
        Update: {
          admin_name?: string | null
          course_id?: string | null
          created_at?: string | null
          enter_transition?: string | null
          hidden?: boolean | null
          hold_ms?: number | null
          id?: string | null
          kind?: string | null
          label?: string | null
          ref_id?: string | null
          step_index?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          ai_credits_limit: number | null
          allowed_course_ids: string[] | null
          allowed_topic_ids: string[] | null
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          tenant_id: string | null
          updated_at: string
          user_id: string
          voice_prefs: Json | null
        }
        ComputedFields: never
        Insert: {
          ai_credits_limit?: number | null
          allowed_course_ids?: string[] | null
          allowed_topic_ids?: string[] | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          tenant_id?: string | null
          updated_at?: string
          user_id: string
          voice_prefs?: Json | null
        }
        Update: {
          ai_credits_limit?: number | null
          allowed_course_ids?: string[] | null
          allowed_topic_ids?: string[] | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          tenant_id?: string | null
          updated_at?: string
          user_id?: string
          voice_prefs?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limit: {
        Row: {
          action: string
          count: number
          id: string
          user_id: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          action: string
          count?: number
          id?: string
          user_id: string
          window_start?: string
        }
        Update: {
          action?: string
          count?: number
          id?: string
          user_id?: string
          window_start?: string
        }
        Relationships: []
      }
      sentence_media_links: {
        Row: {
          created_at: string
          id: string
          media_id: string
          sentence_index: number
          sentence_text: string
          topic_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          media_id: string
          sentence_index: number
          sentence_text: string
          topic_id: string
        }
        Update: {
          created_at?: string
          id?: string
          media_id?: string
          sentence_index?: number
          sentence_text?: string
          topic_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sentence_media_links_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sentence_media_links_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      super_admin_scopes: {
        Row: {
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          tenant_id: string
          user_id: string
        }
        Update: {
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "super_admin_scopes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          created_at: string
          display_name: string
          id: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          id?: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      topic_frames: {
        Row: {
          admin_name: string | null
          background_color: string | null
          background_url: string | null
          course_id: string
          created_at: string
          depth: number
          enter_transition: string
          height: number
          hidden: boolean
          hold_ms: number
          id: string
          opacity: number
          order_index: number
          parent_frame_id: string | null
          rotation: number
          topic_id: string
          transparent_card: boolean
          updated_at: string
          width: number
          x: number
          y: number
          zoom: number
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          background_color?: string | null
          background_url?: string | null
          course_id: string
          created_at?: string
          depth?: number
          enter_transition?: string
          height?: number
          hidden?: boolean
          hold_ms?: number
          id?: string
          opacity?: number
          order_index?: number
          parent_frame_id?: string | null
          rotation?: number
          topic_id: string
          transparent_card?: boolean
          updated_at?: string
          width?: number
          x?: number
          y?: number
          zoom?: number
        }
        Update: {
          admin_name?: string | null
          background_color?: string | null
          background_url?: string | null
          course_id?: string
          created_at?: string
          depth?: number
          enter_transition?: string
          height?: number
          hidden?: boolean
          hold_ms?: number
          id?: string
          opacity?: number
          order_index?: number
          parent_frame_id?: string | null
          rotation?: number
          topic_id?: string
          transparent_card?: boolean
          updated_at?: string
          width?: number
          x?: number
          y?: number
          zoom?: number
        }
        Relationships: [
          {
            foreignKeyName: "topic_frames_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "topic_frames_parent_frame_id_fkey"
            columns: ["parent_frame_id"]
            isOneToOne: false
            referencedRelation: "topic_frames"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "topic_frames_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: true
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      topic_media: {
        Row: {
          created_at: string
          id: string
          media_id: string
          sort_order: number
          topic_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          media_id: string
          sort_order?: number
          topic_id: string
        }
        Update: {
          created_at?: string
          id?: string
          media_id?: string
          sort_order?: number
          topic_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "topic_media_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "topic_media_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      topic_revisions: {
        Row: {
          admin_name: string | null
          content: string | null
          created_at: string
          id: string
          podcast_script: string | null
          saved_by: string | null
          title: string | null
          topic_id: string
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          content?: string | null
          created_at?: string
          id?: string
          podcast_script?: string | null
          saved_by?: string | null
          title?: string | null
          topic_id: string
        }
        Update: {
          admin_name?: string | null
          content?: string | null
          created_at?: string
          id?: string
          podcast_script?: string | null
          saved_by?: string | null
          title?: string | null
          topic_id?: string
        }
        Relationships: []
      }
      topic_script_translations: {
        Row: {
          admin_name: string | null
          created_at: string
          human_edited: NonNullable<Json>
          id: string
          language: string
          provider: string | null
          sentences: NonNullable<Json>
          source_fingerprint: string
          source_sentence_count: number
          status: string
          topic_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          created_at?: string
          human_edited?: NonNullable<Json>
          id?: string
          language: string
          provider?: string | null
          sentences?: NonNullable<Json>
          source_fingerprint?: string
          source_sentence_count?: number
          status?: string
          topic_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          admin_name?: string | null
          created_at?: string
          human_edited?: NonNullable<Json>
          id?: string
          language?: string
          provider?: string | null
          sentences?: NonNullable<Json>
          source_fingerprint?: string
          source_sentence_count?: number
          status?: string
          topic_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "topic_script_translations_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      topic_subframes: {
        Row: {
          admin_name: string | null
          course_id: string
          created_at: string
          enter_transition: string
          height: number
          hold_ms: number
          id: string
          label: string | null
          order_index: number
          parent_subframe_id: string | null
          rotation: number
          topic_id: string
          updated_at: string
          width: number
          x: number
          y: number
          zoom: number
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          course_id: string
          created_at?: string
          enter_transition?: string
          height?: number
          hold_ms?: number
          id?: string
          label?: string | null
          order_index?: number
          parent_subframe_id?: string | null
          rotation?: number
          topic_id: string
          updated_at?: string
          width?: number
          x?: number
          y?: number
          zoom?: number
        }
        Update: {
          admin_name?: string | null
          course_id?: string
          created_at?: string
          enter_transition?: string
          height?: number
          hold_ms?: number
          id?: string
          label?: string | null
          order_index?: number
          parent_subframe_id?: string | null
          rotation?: number
          topic_id?: string
          updated_at?: string
          width?: number
          x?: number
          y?: number
          zoom?: number
        }
        Relationships: [
          {
            foreignKeyName: "topic_subframes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "topic_subframes_parent_subframe_id_fkey"
            columns: ["parent_subframe_id"]
            isOneToOne: false
            referencedRelation: "topic_subframes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "topic_subframes_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      topic_tenants: {
        Row: {
          created_at: string
          tenant_id: string
          topic_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          tenant_id: string
          topic_id: string
        }
        Update: {
          created_at?: string
          tenant_id?: string
          topic_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "topic_tenants_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "topic_tenants_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      topics: {
        Row: {
          admin_name: string | null
          background_url: string | null
          content: string | null
          course_id: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          is_deleted: boolean
          podcast_canvas_enabled: boolean
          podcast_mode: boolean
          podcast_regular_enabled: boolean
          podcast_script: string | null
          presenter_notes: string | null
          sort_order: number
          status: string
          text_template: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_name?: string | null
          background_url?: string | null
          content?: string | null
          course_id: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          is_deleted?: boolean
          podcast_canvas_enabled?: boolean
          podcast_mode?: boolean
          podcast_regular_enabled?: boolean
          podcast_script?: string | null
          presenter_notes?: string | null
          sort_order?: number
          status?: string
          text_template?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_name?: string | null
          background_url?: string | null
          content?: string | null
          course_id?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          is_deleted?: boolean
          podcast_canvas_enabled?: boolean
          podcast_mode?: boolean
          podcast_regular_enabled?: boolean
          podcast_script?: string | null
          presenter_notes?: string | null
          sort_order?: number
          status?: string
          text_template?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "topics_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      user_resource_access: {
        Row: {
          created_at: string
          resource_id: string
          resource_type: Database["public"]["Enums"]["resource_type"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          resource_id: string
          resource_type: Database["public"]["Enums"]["resource_type"]
          user_id: string
        }
        Update: {
          created_at?: string
          resource_id?: string
          resource_type?: Database["public"]["Enums"]["resource_type"]
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          tenant_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          tenant_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          tenant_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      user_tenants: {
        Row: {
          created_at: string
          is_primary: boolean
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          is_primary?: boolean
          tenant_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          is_primary?: boolean
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_tenants_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      watermark_settings: {
        Row: {
          applied_from: string
          caption_text: string
          created_at: string
          enabled_existing: boolean
          enabled_new: boolean
          id: string
          logo_url: string | null
          mark_count: number
          opacity: number
          pattern: string
          size_pct: number
          speed_pct: number
          spotlight_dim_opacity: number
          spotlight_radius_px: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          applied_from?: string
          caption_text?: string
          created_at?: string
          enabled_existing?: boolean
          enabled_new?: boolean
          id?: string
          logo_url?: string | null
          mark_count?: number
          opacity?: number
          pattern?: string
          size_pct?: number
          speed_pct?: number
          spotlight_dim_opacity?: number
          spotlight_radius_px?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          applied_from?: string
          caption_text?: string
          created_at?: string
          enabled_existing?: boolean
          enabled_new?: boolean
          id?: string
          logo_url?: string | null
          mark_count?: number
          opacity?: number
          pattern?: string
          size_pct?: number
          speed_pct?: number
          spotlight_dim_opacity?: number
          spotlight_radius_px?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "watermark_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      can_author_in: { Args: { _slug: string; _uid: string }; Returns: boolean }
      can_media_in: { Args: { _slug: string; _uid: string }; Returns: boolean }
      can_see_album: { Args: { _aid: string; _uid: string }; Returns: boolean }
      can_see_course: { Args: { _cid: string; _uid: string }; Returns: boolean }
      can_see_media: { Args: { _mid: string; _uid: string }; Returns: boolean }
      can_see_tenant: {
        Args: { _slug: string; _uid: string }
        Returns: boolean
      }
      can_see_topic: { Args: { _tid: string; _uid: string }; Returns: boolean }
      can_view_media_via_podcast: {
        Args: { _mid: string; _uid: string }
        Returns: boolean
      }
      can_write_album: {
        Args: { _aid: string; _uid: string }
        Returns: boolean
      }
      can_write_course: {
        Args: { _cid: string; _uid: string }
        Returns: boolean
      }
      can_write_media: {
        Args: { _mid: string; _uid: string }
        Returns: boolean
      }
      can_write_tenant: {
        Args: { _slug: string; _uid: string }
        Returns: boolean
      }
      can_write_topic: {
        Args: { _tid: string; _uid: string }
        Returns: boolean
      }
      check_and_increment_ai_usage: { Args: { _uid: string }; Returns: Json }
      check_rate_limit: {
        Args: { _action: string; _max_per_minute?: number; _uid: string }
        Returns: boolean
      }
      current_tenant_slug: { Args: { _uid: string }; Returns: string }
      has_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"]; _uid: string }
        Returns: boolean
      }
      has_role_in: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _slug: string
          _uid: string
        }
        Returns: boolean
      }
      is_super_admin: { Args: { _uid: string }; Returns: boolean }
      legacy_media_to_migrate: {
        Args: { _limit?: number }
        Returns: {
          admin_name: string
          id: string
          public_url: string
          storage_path: string
          user_id: string
        }[]
      }
      refresh_media_file_missing: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      reorder_sequence: {
        Args: { _ids: string[]; _scope_id?: string; _table: string }
        Returns: number
      }
      sa_can_see_tenant_id: {
        Args: { _tid: string; _uid: string }
        Returns: boolean
      }
      tenant_of_album: { Args: { _album: string }; Returns: string }
      tenant_of_folder: { Args: { _folder: string }; Returns: string }
      tenant_of_media: { Args: { _media: string }; Returns: string }
      tenant_of_topic: { Args: { _topic: string }; Returns: string }
      user_in_tenant: { Args: { _tid: string; _uid: string }; Returns: boolean }
    }
    Enums: {
      app_role:
        | "super_admin"
        | "admin"
        | "editor"
        | "media"
        | "uploader"
        | "presenter"
        | "podcast"
      resource_type: "course" | "topic" | "album" | "media"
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
      app_role: [
        "super_admin",
        "admin",
        "editor",
        "media",
        "uploader",
        "presenter",
        "podcast",
      ],
      resource_type: ["course", "topic", "album", "media"],
    },
  },
} as const
