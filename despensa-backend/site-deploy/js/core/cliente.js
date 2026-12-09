/* ============================================================================
   DESPENSA DIGITAL — frontend conectado ao Supabase.
   Este arquivo troca o modelo antigo (tudo guardado dentro do próprio HTML,
   republicado a cada alteração) por chamadas reais a um banco de dados
   (Postgres, via Supabase), com login de verdade e permissões aplicadas
   pelo SERVIDOR (Row Level Security), não mais pelo navegador.
============================================================================ */

var SUPABASE_URL = "https://jqmnboteogreoomayxpo.supabase.co";
var SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpxbW5ib3Rlb2dyZW9vbWF5eHBvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc0NDM1MTUsImV4cCI6MjEwMzAxOTUxNX0.FbpvWGxMXmaJxhz2NDOv4hDmA5ttmrLYfZTUFEEVv_c";

var sb = (window.__DESPENSA_TEST_CLIENT__) ? window.__DESPENSA_TEST_CLIENT__ : window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

