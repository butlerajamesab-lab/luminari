-- Retires eight functions from the first signal, pattern and trend engines.
-- None can run: the tables they use have changed shape. Nothing calls them.
drop function if exists public.detect_signals_from_stream(text, integer);
drop function if exists public.run_pattern_engine(integer, integer);
drop function if exists public.run_trend_engine();
drop function if exists public.seal_pattern_engine_run(bigint);
drop function if exists public.seal_pattern_engine_run(uuid);
drop function if exists public.seal_strategy_engine_run(uuid);
drop function if exists public.seal_trend_engine_run(bigint);
drop function if exists public.seal_trend_engine_run(uuid);
