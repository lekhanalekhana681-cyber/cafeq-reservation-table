export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      bookings: {
        Row: {
          id: string;
          code: string;
          date: string;
          time: string;
          party: number;
          seating: string;
          table_type?: string;
          has_preorder?: boolean;
          estimated_prep_time?: number;
          food_ready_time?: string | null;
          is_peak_hour?: boolean;
          deposit_required?: boolean;
          deposit_amount?: number;
          kitchen_load?: string;
          name: string;
          phone: string;
          customer_email?: string | null;
          notes: string | null;
          dietary: string[];
          occasion: string | null;
          accessibility: string[];
          window_priority: boolean;
          items: Json;
          total: number;
          paid_amount: number;
          payment_method: string;
          payment_status: string;
          payment_reference?: string | null;
          status: string;
          actual_arrival_time?: string | null;
          confirmed_at?: string;
          created_at: string;
          user_id?: string | null;
          order_type?: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
          table_number?: string | null;
          customer_name?: string | null;
          customer_phone?: string | null;
          delivery_address?: string | null;
          delivery_instructions?: string | null;
          pickup_time?: string | null;
          delivery_fee?: number | null;
          packaging_charge?: number | null;
          kitchen_status?: "new" | "preparing" | "ready" | "completed" | "cancelled";
          accepted_at?: string | null;
          ready_at?: string | null;
          completed_at?: string | null;
          cancellation_reason?: string | null;
          cancelled_by?: string | null;
          payment_required?: boolean;
          payment_state?: string;
          total_amount_paise?: number | null;
          deposit_due_paise?: number;
          amount_paid_paise?: number;
          balance_due_paise?: number | null;
          scheduled_at?: string | null;
          payment_expires_at?: string | null;
          forfeited_at?: string | null;
          forfeit_reason?: string | null;
          customer_id?: string | null;
          cafe_table_id?: string | null;
          slot_duration_minutes?: number;
          is_synthetic?: boolean;
          updated_at?: string;
        };
        Insert: {
          id?: string;
          code: string;
          date: string;
          time: string;
          party: number;
          seating: string;
          table_type?: string;
          has_preorder?: boolean;
          estimated_prep_time?: number;
          food_ready_time?: string | null;
          is_peak_hour?: boolean;
          deposit_required?: boolean;
          deposit_amount?: number;
          kitchen_load?: string;
          name: string;
          phone: string;
          customer_email?: string | null;
          notes?: string | null;
          dietary?: string[];
          occasion?: string | null;
          accessibility?: string[];
          window_priority?: boolean;
          items?: Json;
          total?: number;
          paid_amount?: number;
          payment_method?: string;
          payment_status?: string;
          payment_reference?: string | null;
          status?: string;
          actual_arrival_time?: string | null;
          confirmed_at?: string;
          created_at?: string;
          user_id?: string | null;
          order_type?: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
          table_number?: string | null;
          customer_name?: string | null;
          customer_phone?: string | null;
          delivery_address?: string | null;
          delivery_instructions?: string | null;
          pickup_time?: string | null;
          delivery_fee?: number | null;
          packaging_charge?: number | null;
          kitchen_status?: "new" | "preparing" | "ready" | "completed" | "cancelled";
          accepted_at?: string | null;
          ready_at?: string | null;
          completed_at?: string | null;
          cancellation_reason?: string | null;
          cancelled_by?: string | null;
          payment_required?: boolean;
          payment_state?: string;
          total_amount_paise?: number | null;
          deposit_due_paise?: number;
          amount_paid_paise?: number;
          balance_due_paise?: number | null;
          scheduled_at?: string | null;
          payment_expires_at?: string | null;
          forfeited_at?: string | null;
          forfeit_reason?: string | null;
          customer_id?: string | null;
          cafe_table_id?: string | null;
          slot_duration_minutes?: number;
          is_synthetic?: boolean;
          updated_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          date?: string;
          time?: string;
          party?: number;
          seating?: string;
          table_type?: string;
          has_preorder?: boolean;
          estimated_prep_time?: number;
          food_ready_time?: string | null;
          is_peak_hour?: boolean;
          deposit_required?: boolean;
          deposit_amount?: number;
          kitchen_load?: string;
          name?: string;
          phone?: string;
          customer_email?: string | null;
          notes?: string | null;
          dietary?: string[];
          occasion?: string | null;
          accessibility?: string[];
          window_priority?: boolean;
          items?: Json;
          total?: number;
          paid_amount?: number;
          payment_method?: string;
          payment_status?: string;
          payment_reference?: string | null;
          status?: string;
          actual_arrival_time?: string | null;
          confirmed_at?: string;
          created_at?: string;
          user_id?: string | null;
          order_type?: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
          table_number?: string | null;
          customer_name?: string | null;
          customer_phone?: string | null;
          delivery_address?: string | null;
          delivery_instructions?: string | null;
          pickup_time?: string | null;
          delivery_fee?: number | null;
          packaging_charge?: number | null;
          kitchen_status?: "new" | "preparing" | "ready" | "completed" | "cancelled";
          accepted_at?: string | null;
          ready_at?: string | null;
          completed_at?: string | null;
          cancellation_reason?: string | null;
          cancelled_by?: string | null;
          payment_required?: boolean;
          payment_state?: string;
          total_amount_paise?: number | null;
          deposit_due_paise?: number;
          amount_paid_paise?: number;
          balance_due_paise?: number | null;
          scheduled_at?: string | null;
          payment_expires_at?: string | null;
          forfeited_at?: string | null;
          forfeit_reason?: string | null;
          customer_id?: string | null;
          cafe_table_id?: string | null;
          slot_duration_minutes?: number;
          is_synthetic?: boolean;
          updated_at?: string;
        };
      };
      users: {
        Row: {
          id: string;
          name: string;
          email: string;
          phone: string;
          role: string;
          password_hash: string;
          username?: string | null;
          is_disabled?: boolean;
          created_at: string;
          updated_at?: string;
        };
        Insert: {
          id?: string;
          name: string;
          email: string;
          phone: string;
          role?: string;
          password_hash: string;
          username?: string | null;
          is_disabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          email?: string;
          phone?: string;
          role?: string;
          password_hash?: string;
          username?: string | null;
          is_disabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
      };
      customers: {
        Row: {
          id: string;
          phone: string;
          name: string;
          email: string | null;
          visit_count: number;
          total_spent: number;
          favorite_items: Json;
          first_visited_at: string;
          last_visited_at: string;
          is_synthetic?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Insert: {
          id?: string;
          phone: string;
          name: string;
          email?: string | null;
          visit_count?: number;
          total_spent?: number;
          favorite_items?: Json;
          first_visited_at?: string;
          last_visited_at?: string;
          is_synthetic?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          phone?: string;
          name?: string;
          email?: string | null;
          visit_count?: number;
          total_spent?: number;
          favorite_items?: Json;
          first_visited_at?: string;
          last_visited_at?: string;
          is_synthetic?: boolean;
          created_at?: string;
          updated_at?: string;
        };
      };
      events: {
        Row: {
          id: string;
          title: string;
          description: string | null;
          event_date: string | null;
          event_time: string | null;
          image_url: string | null;
          price: number | null;
          booking_link: string | null;
          active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          description?: string | null;
          event_date?: string | null;
          event_time?: string | null;
          image_url?: string | null;
          price?: number | null;
          booking_link?: string | null;
          active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          description?: string | null;
          event_date?: string | null;
          event_time?: string | null;
          image_url?: string | null;
          price?: number | null;
          booking_link?: string | null;
          active?: boolean;
          created_at?: string;
        };
      };
      cafe_settings: {
        Row: {
          id: string;
          key: string;
          value: string;
        };
        Insert: {
          id?: string;
          key: string;
          value: string;
        };
        Update: {
          id?: string;
          key?: string;
          value?: string;
        };
      };
      menu_items: {
        Row: {
          id: string;
          name: string;
          category: string;
          category_id?: string | null;
          price: number;
          cost?: number | null;
          description: string | null;
          is_veg: boolean;
          is_alcoholic: boolean;
          is_available: boolean;
          is_active?: boolean;
          tag: string | null;
          image_url: string | null;
          prep_time_minutes: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          category: string;
          category_id?: string | null;
          price: number;
          cost?: number | null;
          description?: string | null;
          is_veg?: boolean;
          is_alcoholic?: boolean;
          is_available?: boolean;
          is_active?: boolean;
          tag?: string | null;
          image_url?: string | null;
          prep_time_minutes?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          category?: string;
          category_id?: string | null;
          price?: number;
          cost?: number | null;
          description?: string | null;
          is_veg?: boolean;
          is_alcoholic?: boolean;
          is_available?: boolean;
          is_active?: boolean;
          tag?: string | null;
          image_url?: string | null;
          prep_time_minutes?: number;
          created_at?: string;
          updated_at?: string;
        };
      };
      receipts: {
        Row: {
          id: string;
          booking_code: string;
          receipt_number: string;
          order_id: string | null;
          payment_id: string | null;
          payment_method: string;
          amount: number;
          tax_amount: number;
          items: Json;
          customer_name: string;
          customer_phone: string;
          customer_email: string | null;
          pdf_data: string | null;
          created_at: string;
          emailed_at: string | null;
        };
        Insert: {
          id?: string;
          booking_code: string;
          receipt_number: string;
          order_id?: string | null;
          payment_id?: string | null;
          payment_method?: string;
          amount: number;
          tax_amount?: number;
          items?: Json;
          customer_name: string;
          customer_phone: string;
          customer_email?: string | null;
          pdf_data?: string | null;
          created_at?: string;
          emailed_at?: string | null;
        };
        Update: {
          id?: string;
          booking_code?: string;
          receipt_number?: string;
          order_id?: string | null;
          payment_id?: string | null;
          payment_method?: string;
          amount?: number;
          tax_amount?: number;
          items?: Json;
          customer_name?: string;
          customer_phone?: string;
          customer_email?: string | null;
          pdf_data?: string | null;
          created_at?: string;
          emailed_at?: string | null;
        };
      };
      notification_logs: {
        Row: {
          id: string;
          event_type: string;
          channel: string;
          recipient: string;
          status: string;
          provider: string;
          message_preview: string | null;
          error_message: string | null;
          attempts: number;
          booking_code: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_type: string;
          channel: string;
          recipient: string;
          status?: string;
          provider: string;
          message_preview?: string | null;
          error_message?: string | null;
          attempts?: number;
          booking_code?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_type?: string;
          channel?: string;
          recipient?: string;
          status?: string;
          provider?: string;
          message_preview?: string | null;
          error_message?: string | null;
          attempts?: number;
          booking_code?: string | null;
          created_at?: string;
        };
      };
      menu_categories: {
        Row: {
          id: string;
          slug: string;
          name: string;
          display_order: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          name: string;
          display_order?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          name?: string;
          display_order?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
      };
      cafe_tables: {
        Row: {
          id: string;
          table_code: string;
          table_type_id: string | null;
          table_type_key: string;
          label: string;
          min_capacity: number;
          max_capacity: number;
          zone: "indoor" | "outdoor" | "bar" | "communal";
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          table_code: string;
          table_type_id?: string | null;
          table_type_key: string;
          label: string;
          min_capacity: number;
          max_capacity: number;
          zone?: "indoor" | "outdoor" | "bar" | "communal";
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          table_code?: string;
          table_type_id?: string | null;
          table_type_key?: string;
          label?: string;
          min_capacity?: number;
          max_capacity?: number;
          zone?: "indoor" | "outdoor" | "bar" | "communal";
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
      };
      orders: {
        Row: {
          id: string;
          booking_id: string;
          booking_code: string;
          customer_id: string | null;
          order_type: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
          status: string;
          payment_state: string;
          subtotal_paise: number;
          cgst_paise: number;
          sgst_paise: number;
          packaging_charge_paise: number;
          delivery_fee_paise: number;
          total_paise: number;
          is_synthetic: boolean;
          ordered_at: string;
          completed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          booking_id: string;
          booking_code: string;
          customer_id?: string | null;
          order_type?: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
          status?: string;
          payment_state?: string;
          subtotal_paise?: number;
          cgst_paise?: number;
          sgst_paise?: number;
          packaging_charge_paise?: number;
          delivery_fee_paise?: number;
          total_paise?: number;
          is_synthetic?: boolean;
          ordered_at?: string;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          booking_id?: string;
          booking_code?: string;
          customer_id?: string | null;
          order_type?: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
          status?: string;
          payment_state?: string;
          subtotal_paise?: number;
          cgst_paise?: number;
          sgst_paise?: number;
          packaging_charge_paise?: number;
          delivery_fee_paise?: number;
          total_paise?: number;
          is_synthetic?: boolean;
          ordered_at?: string;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      order_items: {
        Row: {
          id: string;
          order_id: string;
          menu_item_id: string | null;
          menu_category_id: string | null;
          item_name_at_sale: string;
          category_name_at_sale: string | null;
          quantity: number;
          unit_price_paise: number;
          unit_cost_paise: number | null;
          line_total_paise: number;
          line_cost_paise: number | null;
          fulfillment: string;
          kitchen_status: string;
          is_veg: boolean | null;
          is_synthetic: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          menu_item_id?: string | null;
          menu_category_id?: string | null;
          item_name_at_sale: string;
          category_name_at_sale?: string | null;
          quantity: number;
          unit_price_paise: number;
          unit_cost_paise?: number | null;
          fulfillment?: string;
          kitchen_status?: string;
          is_veg?: boolean | null;
          is_synthetic?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          menu_item_id?: string | null;
          menu_category_id?: string | null;
          item_name_at_sale?: string;
          category_name_at_sale?: string | null;
          quantity?: number;
          unit_price_paise?: number;
          unit_cost_paise?: number | null;
          fulfillment?: string;
          kitchen_status?: string;
          is_veg?: boolean | null;
          is_synthetic?: boolean;
          created_at?: string;
        };
      };
      booking_status_history: {
        Row: {
          id: string;
          booking_id: string;
          booking_code: string;
          old_status: string | null;
          new_status: string;
          changed_by: string;
          source: string;
          reason: string | null;
          is_synthetic: boolean;
          changed_at: string;
        };
        Insert: {
          id?: string;
          booking_id: string;
          booking_code: string;
          old_status?: string | null;
          new_status: string;
          changed_by?: string;
          source?: string;
          reason?: string | null;
          is_synthetic?: boolean;
          changed_at?: string;
        };
        Update: {
          id?: string;
          booking_id?: string;
          booking_code?: string;
          old_status?: string | null;
          new_status?: string;
          changed_by?: string;
          source?: string;
          reason?: string | null;
          is_synthetic?: boolean;
          changed_at?: string;
        };
      };
      booking_form_events: {
        Row: {
          id: string;
          session_id: string;
          event_name:
            | "form_started"
            | "order_type_selected"
            | "slot_selected"
            | "table_selected"
            | "preorder_added"
            | "checkout_started"
            | "payment_failed"
            | "booking_submitted"
            | "form_abandoned";
          order_type: string | null;
          booking_code: string | null;
          user_id: string | null;
          step_number: number | null;
          metadata: Json;
          is_synthetic: boolean;
          occurred_at: string;
        };
        Insert: {
          id?: string;
          session_id: string;
          event_name:
            | "form_started"
            | "order_type_selected"
            | "slot_selected"
            | "table_selected"
            | "preorder_added"
            | "checkout_started"
            | "payment_failed"
            | "booking_submitted"
            | "form_abandoned";
          order_type?: string | null;
          booking_code?: string | null;
          user_id?: string | null;
          step_number?: number | null;
          metadata?: Json;
          is_synthetic?: boolean;
          occurred_at?: string;
        };
        Update: {
          id?: string;
          session_id?: string;
          event_name?:
            | "form_started"
            | "order_type_selected"
            | "slot_selected"
            | "table_selected"
            | "preorder_added"
            | "checkout_started"
            | "payment_failed"
            | "booking_submitted"
            | "form_abandoned";
          order_type?: string | null;
          booking_code?: string | null;
          user_id?: string | null;
          step_number?: number | null;
          metadata?: Json;
          is_synthetic?: boolean;
          occurred_at?: string;
        };
      };
      notification_preferences: {
        Row: {
          id: string;
          user_id: string | null;
          phone: string | null;
          email: string | null;
          sms_enabled: boolean;
          email_enabled: boolean;
          whatsapp_enabled: boolean;
          reminders_enabled: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          phone?: string | null;
          email?: string | null;
          sms_enabled?: boolean;
          email_enabled?: boolean;
          whatsapp_enabled?: boolean;
          reminders_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string | null;
          phone?: string | null;
          email?: string | null;
          sms_enabled?: boolean;
          email_enabled?: boolean;
          whatsapp_enabled?: boolean;
          reminders_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      record_customer_visit: {
        Args: {
          _phone: string;
          _name: string;
          _email: string;
          _amount: number;
        };
        Returns: void;
      };
      kds_set_item_status: {
        Args: {
          _code: string;
          _item_ids: string[];
          _next: string;
          _expected?: string | null;
          _reason?: string | null;
          _actor?: string | null;
        };
        Returns: Database["public"]["Tables"]["bookings"]["Row"];
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}
