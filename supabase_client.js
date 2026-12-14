import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/+esm';

// The anon key is safe to use in a browser. Database access is protected by RLS
// policies in database.sql; never put a Supabase service-role key here.
const supabaseUrl = 'https://vevdgjnopyoykgpiqlke.supabase.co';
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZldmRnam5vcHlveWtncGlxbGtlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyNjcwNTksImV4cCI6MjExMjg0MzA1OX0.IkrzGN5Nv7agpzq7ENrTKnXDlq5keALUnUrLr-0Qo3A';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
