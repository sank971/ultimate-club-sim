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
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      academy_prospects: {
        Row: {
          birth_date: string
          club_id: string
          created_at: string
          first_name: string
          id: string
          last_name: string
          nationality: string
          overall: number
          potential: number
          primary_position: string
          promoted_on: string | null
          promoted_player_id: string | null
          status: string
          world_id: string
        }
        Insert: {
          birth_date: string
          club_id: string
          created_at?: string
          first_name: string
          id?: string
          last_name: string
          nationality: string
          overall: number
          potential: number
          primary_position: string
          promoted_on?: string | null
          promoted_player_id?: string | null
          status?: string
          world_id: string
        }
        Update: {
          birth_date?: string
          club_id?: string
          created_at?: string
          first_name?: string
          id?: string
          last_name?: string
          nationality?: string
          overall?: number
          potential?: number
          primary_position?: string
          promoted_on?: string | null
          promoted_player_id?: string | null
          status?: string
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "academy_prospects_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "academy_prospects_promoted_player_id_fkey"
            columns: ["promoted_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "academy_prospects_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      club_finances: {
        Row: {
          amount: number
          category: string
          club_id: string
          created_at: string
          description: string | null
          id: string
          occurred_on: string
          season_id: string | null
        }
        Insert: {
          amount: number
          category: string
          club_id: string
          created_at?: string
          description?: string | null
          id?: string
          occurred_on: string
          season_id?: string | null
        }
        Update: {
          amount?: number
          category?: string
          club_id?: string
          created_at?: string
          description?: string | null
          id?: string
          occurred_on?: string
          season_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "club_finances_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_finances_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      clubs: {
        Row: {
          ai_profile: string
          balance: number
          board_objective: string
          competition_id: string
          created_at: string
          id: string
          manager_id: string | null
          manager_reputation: number
          name: string
          primary_color: string
          reputation: number
          secondary_color: string
          short_name: string
          slug: string
          supporters: number
          transfer_budget: number
          wage_budget: number
          world_id: string
        }
        Insert: {
          ai_profile?: string
          balance?: number
          board_objective?: string
          competition_id: string
          created_at?: string
          id?: string
          manager_id?: string | null
          manager_reputation?: number
          name: string
          primary_color?: string
          reputation?: number
          secondary_color?: string
          short_name: string
          slug: string
          supporters?: number
          transfer_budget?: number
          wage_budget?: number
          world_id: string
        }
        Update: {
          ai_profile?: string
          balance?: number
          board_objective?: string
          competition_id?: string
          created_at?: string
          id?: string
          manager_id?: string | null
          manager_reputation?: number
          name?: string
          primary_color?: string
          reputation?: number
          secondary_color?: string
          short_name?: string
          slug?: string
          supporters?: number
          transfer_budget?: number
          wage_budget?: number
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "clubs_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clubs_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      competitions: {
        Row: {
          country_id: string | null
          id: string
          level: number
          name: string
          short_name: string
          type: string
          world_id: string
        }
        Insert: {
          country_id?: string | null
          id?: string
          level?: number
          name: string
          short_name: string
          type?: string
          world_id: string
        }
        Update: {
          country_id?: string | null
          id?: string
          level?: number
          name?: string
          short_name?: string
          type?: string
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "competitions_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitions_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      countries: {
        Row: {
          code: string
          coefficient: number
          id: string
          name: string
          world_id: string
        }
        Insert: {
          code: string
          coefficient?: number
          id?: string
          name: string
          world_id: string
        }
        Update: {
          code?: string
          coefficient?: number
          id?: string
          name?: string
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "countries_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      game_worlds: {
        Row: {
          created_at: string
          game_date: string
          id: string
          name: string
          season_number: number
          slug: string
          speed: string
          status: string
        }
        Insert: {
          created_at?: string
          game_date: string
          id?: string
          name: string
          season_number?: number
          slug: string
          speed?: string
          status?: string
        }
        Update: {
          created_at?: string
          game_date?: string
          id?: string
          name?: string
          season_number?: number
          slug?: string
          speed?: string
          status?: string
        }
        Relationships: []
      }
      lineups: {
        Row: {
          bench: Json
          captain_id: string | null
          club_id: string
          formation: string
          id: string
          slots: Json
          updated_at: string
        }
        Insert: {
          bench?: Json
          captain_id?: string | null
          club_id: string
          formation?: string
          id?: string
          slots?: Json
          updated_at?: string
        }
        Update: {
          bench?: Json
          captain_id?: string | null
          club_id?: string
          formation?: string
          id?: string
          slots?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lineups_captain_id_fkey"
            columns: ["captain_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lineups_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: true
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      match_events: {
        Row: {
          club_id: string | null
          detail: string | null
          id: string
          match_id: string
          minute: number
          player_id: string | null
          secondary_player_id: string | null
          type: string
        }
        Insert: {
          club_id?: string | null
          detail?: string | null
          id?: string
          match_id: string
          minute: number
          player_id?: string | null
          secondary_player_id?: string | null
          type: string
        }
        Update: {
          club_id?: string | null
          detail?: string | null
          id?: string
          match_id?: string
          minute?: number
          player_id?: string | null
          secondary_player_id?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "match_events_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_events_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_events_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_events_secondary_player_id_fkey"
            columns: ["secondary_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      match_players: {
        Row: {
          assists: number
          club_id: string
          goals: number
          id: string
          is_starter: boolean
          key_passes: number
          match_id: string
          minutes: number
          player_id: string
          position: string
          rating: number | null
          saves: number
          shots: number
          shots_on_target: number
          tackles: number
        }
        Insert: {
          assists?: number
          club_id: string
          goals?: number
          id?: string
          is_starter?: boolean
          key_passes?: number
          match_id: string
          minutes?: number
          player_id: string
          position: string
          rating?: number | null
          saves?: number
          shots?: number
          shots_on_target?: number
          tackles?: number
        }
        Update: {
          assists?: number
          club_id?: string
          goals?: number
          id?: string
          is_starter?: boolean
          key_passes?: number
          match_id?: string
          minutes?: number
          player_id?: string
          position?: string
          rating?: number | null
          saves?: number
          shots?: number
          shots_on_target?: number
          tackles?: number
        }
        Relationships: [
          {
            foreignKeyName: "match_players_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_players_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_players_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      matches: {
        Row: {
          away_club_id: string
          away_score: number | null
          away_xg: number | null
          competition_id: string
          home_club_id: string
          home_score: number | null
          home_xg: number | null
          id: string
          matchday: number
          played_at: string | null
          possession_home: number | null
          scheduled_date: string
          season_id: string
          stats: Json | null
          status: string
          world_id: string
        }
        Insert: {
          away_club_id: string
          away_score?: number | null
          away_xg?: number | null
          competition_id: string
          home_club_id: string
          home_score?: number | null
          home_xg?: number | null
          id?: string
          matchday: number
          played_at?: string | null
          possession_home?: number | null
          scheduled_date: string
          season_id: string
          stats?: Json | null
          status?: string
          world_id: string
        }
        Update: {
          away_club_id?: string
          away_score?: number | null
          away_xg?: number | null
          competition_id?: string
          home_club_id?: string
          home_score?: number | null
          home_xg?: number | null
          id?: string
          matchday?: number
          played_at?: string | null
          possession_home?: number | null
          scheduled_date?: string
          season_id?: string
          stats?: Json | null
          status?: string
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "matches_away_club_id_fkey"
            columns: ["away_club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_home_club_id_fkey"
            columns: ["home_club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      news: {
        Row: {
          body: string | null
          created_at: string
          data: Json | null
          id: string
          season_id: string | null
          title: string
          type: string
          world_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          data?: Json | null
          id?: string
          season_id?: string | null
          title: string
          type: string
          world_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          data?: Json | null
          id?: string
          season_id?: string | null
          title?: string
          type?: string
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "news_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "news_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          club_id: string | null
          created_at: string
          id: string
          read: boolean
          title: string
          type: string
          user_id: string
          world_id: string | null
        }
        Insert: {
          body?: string | null
          club_id?: string | null
          created_at?: string
          id?: string
          read?: boolean
          title: string
          type: string
          user_id: string
          world_id?: string | null
        }
        Update: {
          body?: string | null
          club_id?: string | null
          created_at?: string
          id?: string
          read?: boolean
          title?: string
          type?: string
          user_id?: string
          world_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notifications_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      player_attributes: {
        Row: {
          acceleration: number
          aerial_ability: number
          aggression: number
          agility: number
          anticipation: number
          composure: number
          concentration: number
          crossing: number
          decisions: number
          diving: number
          dribbling: number
          finishing: number
          first_touch: number
          free_kicks: number
          gk_positioning: number
          handling: number
          jumping: number
          kicking: number
          leadership: number
          one_on_ones: number
          pace: number
          passing: number
          penalties: number
          player_id: string
          positioning: number
          reflexes: number
          stamina: number
          strength: number
          tackling: number
          technique: number
          vision: number
        }
        Insert: {
          acceleration?: number
          aerial_ability?: number
          aggression?: number
          agility?: number
          anticipation?: number
          composure?: number
          concentration?: number
          crossing?: number
          decisions?: number
          diving?: number
          dribbling?: number
          finishing?: number
          first_touch?: number
          free_kicks?: number
          gk_positioning?: number
          handling?: number
          jumping?: number
          kicking?: number
          leadership?: number
          one_on_ones?: number
          pace?: number
          passing?: number
          penalties?: number
          player_id: string
          positioning?: number
          reflexes?: number
          stamina?: number
          strength?: number
          tackling?: number
          technique?: number
          vision?: number
        }
        Update: {
          acceleration?: number
          aerial_ability?: number
          aggression?: number
          agility?: number
          anticipation?: number
          composure?: number
          concentration?: number
          crossing?: number
          decisions?: number
          diving?: number
          dribbling?: number
          finishing?: number
          first_touch?: number
          free_kicks?: number
          gk_positioning?: number
          handling?: number
          jumping?: number
          kicking?: number
          leadership?: number
          one_on_ones?: number
          pace?: number
          passing?: number
          penalties?: number
          player_id?: string
          positioning?: number
          reflexes?: number
          stamina?: number
          strength?: number
          tackling?: number
          technique?: number
          vision?: number
        }
        Relationships: [
          {
            foreignKeyName: "player_attributes_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: true
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      player_contracts: {
        Row: {
          club_id: string
          created_at: string
          end_date: string
          id: string
          player_id: string
          squad_status: string
          start_date: string
          weekly_wage: number
        }
        Insert: {
          club_id: string
          created_at?: string
          end_date: string
          id?: string
          player_id: string
          squad_status?: string
          start_date: string
          weekly_wage?: number
        }
        Update: {
          club_id?: string
          created_at?: string
          end_date?: string
          id?: string
          player_id?: string
          squad_status?: string
          start_date?: string
          weekly_wage?: number
        }
        Relationships: [
          {
            foreignKeyName: "player_contracts_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_contracts_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      player_hidden_attributes: {
        Row: {
          adaptability: number
          ambition: number
          big_matches: number
          consistency: number
          injury_resistance: number
          loyalty: number
          player_id: string
          potential: number
          professionalism: number
        }
        Insert: {
          adaptability?: number
          ambition?: number
          big_matches?: number
          consistency?: number
          injury_resistance?: number
          loyalty?: number
          player_id: string
          potential?: number
          professionalism?: number
        }
        Update: {
          adaptability?: number
          ambition?: number
          big_matches?: number
          consistency?: number
          injury_resistance?: number
          loyalty?: number
          player_id?: string
          potential?: number
          professionalism?: number
        }
        Relationships: [
          {
            foreignKeyName: "player_hidden_attributes_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: true
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      player_injuries: {
        Row: {
          created_at: string
          id: string
          occurred_on: string
          player_id: string
          return_date: string
          severity: string
          type: string
        }
        Insert: {
          created_at?: string
          id?: string
          occurred_on: string
          player_id: string
          return_date: string
          severity?: string
          type: string
        }
        Update: {
          created_at?: string
          id?: string
          occurred_on?: string
          player_id?: string
          return_date?: string
          severity?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_injuries_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      player_progress: {
        Row: {
          attribute: string
          created_at: string
          focus: string
          id: string
          new_value: number
          occurred_on: string
          old_value: number
          player_id: string
        }
        Insert: {
          attribute: string
          created_at?: string
          focus?: string
          id?: string
          new_value: number
          occurred_on: string
          old_value: number
          player_id: string
        }
        Update: {
          attribute?: string
          created_at?: string
          focus?: string
          id?: string
          new_value?: number
          occurred_on?: string
          old_value?: number
          player_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_progress_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      player_training: {
        Row: {
          focus: string
          intensity: string
          player_id: string
          updated_at: string
        }
        Insert: {
          focus?: string
          intensity?: string
          player_id: string
          updated_at?: string
        }
        Update: {
          focus?: string
          intensity?: string
          player_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_training_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: true
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      players: {
        Row: {
          birth_date: string
          club_id: string | null
          condition: number
          created_at: string
          fatigue: number
          first_name: string
          form: number
          height_cm: number
          id: string
          last_name: string
          market_value: number
          morale: number
          nationality: string
          overall: number
          popularity: number
          preferred_foot: string
          primary_position: string
          secondary_positions: string[]
          weight_kg: number
          world_id: string
        }
        Insert: {
          birth_date: string
          club_id?: string | null
          condition?: number
          created_at?: string
          fatigue?: number
          first_name: string
          form?: number
          height_cm?: number
          id?: string
          last_name: string
          market_value?: number
          morale?: number
          nationality?: string
          overall?: number
          popularity?: number
          preferred_foot?: string
          primary_position: string
          secondary_positions?: string[]
          weight_kg?: number
          world_id: string
        }
        Update: {
          birth_date?: string
          club_id?: string | null
          condition?: number
          created_at?: string
          fatigue?: number
          first_name?: string
          form?: number
          height_cm?: number
          id?: string
          last_name?: string
          market_value?: number
          morale?: number
          nationality?: string
          overall?: number
          popularity?: number
          preferred_foot?: string
          primary_position?: string
          secondary_positions?: string[]
          weight_kg?: number
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "players_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "players_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      press_interviews: {
        Row: {
          boost_match_id: string | null
          choice: string
          club_id: string
          created_at: string
          id: string
          match_id: string
          motivation_boost: number
          phase: string
          prediction: string | null
          prediction_correct: boolean | null
          reputation_delta: number
          world_id: string
        }
        Insert: {
          boost_match_id?: string | null
          choice: string
          club_id: string
          created_at?: string
          id?: string
          match_id: string
          motivation_boost?: number
          phase: string
          prediction?: string | null
          prediction_correct?: boolean | null
          reputation_delta?: number
          world_id: string
        }
        Update: {
          boost_match_id?: string | null
          choice?: string
          club_id?: string
          created_at?: string
          id?: string
          match_id?: string
          motivation_boost?: number
          phase?: string
          prediction?: string | null
          prediction_correct?: boolean | null
          reputation_delta?: number
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "press_interviews_boost_match_id_fkey"
            columns: ["boost_match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "press_interviews_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "press_interviews_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "press_interviews_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          id: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
        }
        Relationships: []
      }
      season_awards: {
        Row: {
          category: string
          club_id: string
          created_at: string
          id: string
          player_id: string
          season_id: string
          stat_value: number
          world_id: string
        }
        Insert: {
          category: string
          club_id: string
          created_at?: string
          id?: string
          player_id: string
          season_id: string
          stat_value: number
          world_id: string
        }
        Update: {
          category?: string
          club_id?: string
          created_at?: string
          id?: string
          player_id?: string
          season_id?: string
          stat_value?: number
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "season_awards_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "season_awards_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "season_awards_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "season_awards_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      season_groups: {
        Row: {
          club_id: string
          created_at: string
          group_label: string
          id: string
          season_id: string
        }
        Insert: {
          club_id: string
          created_at?: string
          group_label: string
          id?: string
          season_id: string
        }
        Update: {
          club_id?: string
          created_at?: string
          group_label?: string
          id?: string
          season_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "season_groups_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "season_groups_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      seasons: {
        Row: {
          competition_id: string
          created_at: string
          current_matchday: number
          id: string
          label: string
          started_on: string | null
          status: string
          world_id: string
        }
        Insert: {
          competition_id: string
          created_at?: string
          current_matchday?: number
          id?: string
          label: string
          started_on?: string | null
          status?: string
          world_id: string
        }
        Update: {
          competition_id?: string
          created_at?: string
          current_matchday?: number
          id?: string
          label?: string
          started_on?: string | null
          status?: string
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "seasons_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seasons_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      stadiums: {
        Row: {
          capacity: number
          club_id: string
          id: string
          name: string
          quality: number
          ticket_price: number
        }
        Insert: {
          capacity?: number
          club_id: string
          id?: string
          name: string
          quality?: number
          ticket_price?: number
        }
        Update: {
          capacity?: number
          club_id?: string
          id?: string
          name?: string
          quality?: number
          ticket_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "stadiums_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: true
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      standings: {
        Row: {
          club_id: string
          drawn: number
          goals_against: number
          goals_for: number
          id: string
          lost: number
          played: number
          points: number
          season_id: string
          won: number
        }
        Insert: {
          club_id: string
          drawn?: number
          goals_against?: number
          goals_for?: number
          id?: string
          lost?: number
          played?: number
          points?: number
          season_id: string
          won?: number
        }
        Update: {
          club_id?: string
          drawn?: number
          goals_against?: number
          goals_for?: number
          id?: string
          lost?: number
          played?: number
          points?: number
          season_id?: string
          won?: number
        }
        Relationships: [
          {
            foreignKeyName: "standings_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "standings_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      tactics: {
        Row: {
          build_up: string
          club_id: string
          counter_attack: boolean
          defensive_line: string
          formation: string
          id: string
          mentality: string
          passing_style: string
          pressing: string
          tempo: string
          width: string
        }
        Insert: {
          build_up?: string
          club_id: string
          counter_attack?: boolean
          defensive_line?: string
          formation?: string
          id?: string
          mentality?: string
          passing_style?: string
          pressing?: string
          tempo?: string
          width?: string
        }
        Update: {
          build_up?: string
          club_id?: string
          counter_attack?: boolean
          defensive_line?: string
          formation?: string
          id?: string
          mentality?: string
          passing_style?: string
          pressing?: string
          tempo?: string
          width?: string
        }
        Relationships: [
          {
            foreignKeyName: "tactics_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: true
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      transfer_offers: {
        Row: {
          amount: number
          counter_amount: number | null
          created_at: string
          from_club_id: string
          id: string
          player_id: string
          responded_at: string | null
          status: string
          to_club_id: string
          world_id: string
        }
        Insert: {
          amount: number
          counter_amount?: number | null
          created_at?: string
          from_club_id: string
          id?: string
          player_id: string
          responded_at?: string | null
          status?: string
          to_club_id: string
          world_id: string
        }
        Update: {
          amount?: number
          counter_amount?: number | null
          created_at?: string
          from_club_id?: string
          id?: string
          player_id?: string
          responded_at?: string | null
          status?: string
          to_club_id?: string
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transfer_offers_from_club_id_fkey"
            columns: ["from_club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfer_offers_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfer_offers_to_club_id_fkey"
            columns: ["to_club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfer_offers_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
      transfers: {
        Row: {
          created_at: string
          fee: number
          from_club_id: string | null
          id: string
          occurred_on: string
          player_id: string
          season_id: string | null
          to_club_id: string
          world_id: string
        }
        Insert: {
          created_at?: string
          fee?: number
          from_club_id?: string | null
          id?: string
          occurred_on: string
          player_id: string
          season_id?: string | null
          to_club_id: string
          world_id: string
        }
        Update: {
          created_at?: string
          fee?: number
          from_club_id?: string | null
          id?: string
          occurred_on?: string
          player_id?: string
          season_id?: string | null
          to_club_id?: string
          world_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transfers_from_club_id_fkey"
            columns: ["from_club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfers_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfers_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfers_to_club_id_fkey"
            columns: ["to_club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfers_world_id_fkey"
            columns: ["world_id"]
            isOneToOne: false
            referencedRelation: "game_worlds"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      my_club_ids: { Args: never; Returns: string[] }
      my_world_ids: { Args: never; Returns: string[] }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
