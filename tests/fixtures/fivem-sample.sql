-- Datos SINTÉTICOS para pruebas (no provienen del dump real). Replican los FORMATOS verificados en `mdp`.
-- Solo para la base de pruebas local (mdp_test). NUNCA ejecutar en producción.
SET NAMES utf8mb4;
INSERT INTO jobs (name, label, whitelisted) VALUES ('police','Policia',1),('police','Policia',1),('offpolice','Policia',1),('ambulance','SAME',1),('mechanic','Mecánico',1),('unemployed','Desempleado',1),('ndrangheta','Organización Prueba',0);
INSERT INTO job_grades (job_name, grade, name, label, salary, skin_male, skin_female, type) VALUES
 ('police',0,'recruit','Recluta',1000,'{}','{}',''),('police',15,'jefe','Comisario',5000,'{}','{}',''),('police',30,'director','Director',9000,'{}','{}',''),
 ('offpolice',0,'recruit','Recluta',0,'{}','{}',''),('ambulance',0,'interno','Interno',800,'{}','{}',''),('ambulance',16,'boss','Director',8000,'{}','{}',''),
 ('mechanic',0,'novato','Novato',500,'{}','{}',''),('mechanic',15,'boss','Dueño',5000,'{}','{}',''),('unemployed',0,'unemployed','',0,'{}','{}','');
INSERT INTO users (identifier, accounts, `group`, inventory, job, job_grade, loadout, metadata, status, firstname, lastname, steam, discord_id, job2, job2_grade, online, is_dead, armor, warns, tiempo_acumulado) VALUES
 ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1','{"money":100,"bank":5000,"black_money":0,"vip":0}','user',
  '[{"slot":1,"name":"WEAPON_PISTOL","count":1,"metadata":{"serial":"TEST000001","durability":90,"ammo":12,"components":[],"registered":"Prueba Uno"}},{"slot":2,"name":"bandage","count":3}]',
  'police',30,'[]','[]','[{"name":"hunger","percent":50.5,"val":505000},{"name":"thirst","percent":40,"val":400000}]','Prueba','Uno','76561198000000001','300000000000000001','unemployed','0',0,0,50,'[]',120),
 ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2','{"money":0,"bank":100,"black_money":50,"vip":0}','user','[]','offpolice',30,'[]','[]','[]','Prueba','Dos','300000000000000002',NULL,'unemployed','0',0,1,0,'[]',10),
 ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3','{"money":0,"bank":0,"black_money":0,"vip":0}','user','[]','police',15,'[]','[]','[]','Prueba','Tres',NULL,NULL,'mechanic','15',0,0,0,'[]',0),
 ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4','{"money":0,"bank":0,"black_money":0,"vip":0}','user','[]','ambulance',0,'[]','[]','[]','Prueba','Cuatro',NULL,NULL,'unemployed','0',0,0,0,'[]',0);
INSERT INTO mrv_mafias (id, name, metadata, level, expiration_date, jefe_id, strike, extra_slots, discord_ids) VALUES
 (1,'mafia_prueba','{"members":{"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1":{"rank":1,"name":"uno"},"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2":{"rank":0,"name":"dos"}},"vehicleList":["sultan"]}',3,'2030-01-01 00:00:00',NULL,NULL,0,'{"300000000000000001":{"name":"uno","rank":1}}'),
 (2,'mafia_sin_jefe','{"members":{"6":{"rank":0,"name":"invalido"}}}',1,'2020-01-01 00:00:00','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3',NULL,0,NULL);
INSERT INTO ox_inventory (owner, name, data) VALUES ('mafia_prueba','mafia_prueba','[{"slot":1,"name":"ammo-9","count":50}]');
INSERT INTO owned_vehicles (owner, plate, vehicle, type, job, `stored`) VALUES
 ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1','TEST 01','{"model":970598228,"plate":"TEST 01","bodyHealth":1000.0,"modEngine":2}','car',NULL,1),
 ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2','POL 01','{"model":-1627000575,"plate":"POL 01"}','car','police',0);
INSERT INTO vehicles (name, model, price, category) VALUES ('Sultan','sultan',100000,'gamamedia'),('Patrulla','police2',0,'gamaalta');
INSERT INTO vehicle_categories (name, label) VALUES ('gamamedia','Gama Media'),('gamaalta','Gama Alta');
INSERT INTO addon_account (name, label, shared) VALUES ('society_police','Police',1);
INSERT INTO addon_account_data (account_name, money, owner) VALUES ('society_police',1000,NULL),('society_police',1000,NULL);
INSERT INTO player_houses (house, citizenid, owner, keyholders) VALUES ('casa prueba','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1','["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1"]');
INSERT INTO house_bills (house, total, breakdown) VALUES ('casa prueba',100,'{"water":50,"electricity":50}');
INSERT INTO properties (name, label, entering, price) VALUES ('Prop1','Propiedad de prueba','{"x":1.0,"y":2.0,"z":3.0}',1000);
INSERT INTO billing (identifier, sender, target_type, target, label, amount) VALUES ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2','society','society_police','Multa de prueba',500);
INSERT INTO bm_admin_users (id, steam_id, discord_id, discord_name, grade, active) VALUES (10,'110000100000001','300000000000000010','admin_prueba',50,1),(11,NULL,'300000000000000011','inactivo',80,0),(12,NULL,'300000000000000012','grado_99',99,1),(13,NULL,'300000000000000013','admin_prueba_2',50,1);
INSERT INTO admin_permissions (grade, permission, allowed) VALUES (30,'kick',1),(30,'warn',1),(50,'kick',1),(50,'warn',1),(50,'ban',1),(50,'setjob',1),(80,'ban',1),(80,'freeze',1),(100,'ban',1),(100,'kick',1);
INSERT INTO bm_bans (ban_id, target_name, reason, staff_name, staff_identifier, duration_label, created_at, expires_at, active) VALUES ('BAN0001','Prueba Dos','Prueba de baneo','admin_prueba','license:bbbb','7 días',UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY),1);
INSERT INTO bm_ban_identifiers (ban_id, identifier) VALUES ('BAN0001','license:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2');
INSERT INTO ck_logs (staff_identifier, target_identifier, staff_name, target_name, reason, `timestamp`) VALUES ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4','Prueba Uno','Prueba Cuatro','CK de prueba',UTC_TIMESTAMP());
INSERT INTO bans (identifier, reason, admin, expiration) VALUES ('license:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3','Ban legacy de prueba','admin',0);
INSERT INTO tickets (ticket_id, discord_channel_id, user_id, username, category, status, created_at) VALUES ('T-0001','900000000000000001','300000000000000001','uno','soporte','open',UTC_TIMESTAMP()),('T-0002','900000000000000002','300000000000000002','dos','reporte','closed',UTC_TIMESTAMP());
INSERT INTO items (name, label, weight, rare, can_remove) VALUES ('bandage','Venda',1,0,1);
