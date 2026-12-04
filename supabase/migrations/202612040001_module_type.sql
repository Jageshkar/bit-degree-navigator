-- Run once in Supabase SQL Editor before deploying v0.6.
-- Existing modules default to C until a new workbook with a Type row is imported.
ALTER TABLE public.navigator_modules
  ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'C'
  CHECK (type IN ('C','E'));

-- Replaces prior dataset RPC so new uploads retain module type.
CREATE OR REPLACE FUNCTION public.navigator_replace_dataset(payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE module_count integer; student_count integer; result_count integer;
BEGIN
  IF jsonb_typeof(payload->'modules') <> 'array'
     OR jsonb_typeof(payload->'students') <> 'array'
     OR jsonb_typeof(payload->'results') <> 'array' THEN
    RAISE EXCEPTION 'Invalid dataset structure';
  END IF;
  DELETE FROM public.navigator_results WHERE registration IS NOT NULL;
  DELETE FROM public.navigator_students WHERE registration IS NOT NULL;
  DELETE FROM public.navigator_modules WHERE code IS NOT NULL;
  INSERT INTO public.navigator_modules(code, credits, fee, type)
    SELECT x.code, x.credits, x.fee, COALESCE(x.type, 'C')
    FROM jsonb_to_recordset(payload->'modules') AS x(code text, credits integer, fee numeric, type text);
  GET DIAGNOSTICS module_count = ROW_COUNT;
  INSERT INTO public.navigator_students(registration)
    SELECT x.registration FROM jsonb_to_recordset(payload->'students') AS x(registration text);
  GET DIAGNOSTICS student_count = ROW_COUNT;
  INSERT INTO public.navigator_results(registration,code,grade)
    SELECT x.registration,x.code,x.grade
    FROM jsonb_to_recordset(payload->'results') AS x(registration text, code text, grade text);
  GET DIAGNOSTICS result_count = ROW_COUNT;
  RETURN jsonb_build_object('modules',module_count,'students',student_count,'results',result_count);
END;
$$;
REVOKE ALL ON FUNCTION public.navigator_replace_dataset(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.navigator_replace_dataset(jsonb) TO service_role;
GRANT SELECT ON public.navigator_students, public.navigator_modules, public.navigator_results TO service_role;
