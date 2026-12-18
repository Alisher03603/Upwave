import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const SUPABASE_URL = "https://sedhrkbwmqovuqgjkaaj.supabase.co";

const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Sp2ohbGklBtEVZx-vfoxRw_gaFwoVqM";

export const supabase = createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
);
