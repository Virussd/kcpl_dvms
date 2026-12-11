<?php
declare(strict_types=1);

function connectDatabase(): PDO {
  $host = getenv('KH_DB_HOST') ?: 'localhost';
  $db   = getenv('KH_DB_NAME') ?: 'kothari_kcpl_dvms';
  $user = getenv('KH_DB_USER') ?: 'kothari_kcpl_dvms';
  $pass = getenv('KH_DB_PASS') ?: 'Kcpl@99231014';
  return new PDO("mysql:host=$host;dbname=$db;charset=utf8mb4",$user,$pass,[
    PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC
  ]);
}
