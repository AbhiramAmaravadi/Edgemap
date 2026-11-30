-- Test database roles: the app connects as netsim_app (rows only), like in production.
CREATE ROLE netsim_app LOGIN PASSWORD 'netsim_app_test';
