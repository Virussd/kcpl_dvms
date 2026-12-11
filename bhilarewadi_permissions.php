<?php
declare(strict_types=1);

function findPermissionOverride(PDO $pdo, string $table, string $ownerColumn, string $ownerId, string $code): ?bool {
  $query = $pdo->prepare("SELECT up.allowed FROM `$table` up JOIN permissions p ON p.id=up.permission_id WHERE up.`$ownerColumn`=? AND p.code=? LIMIT 1");
  $query->execute([$ownerId, $code]);
  $allowed = $query->fetchColumn();
  return $allowed === false ? null : (bool)$allowed;
}

function effectivePermission(PDO $pdo, array $profile, string $userId, string $code): bool {
  $allowed = findPermissionOverride($pdo, 'user_permissions', 'user_id', $userId, $code);
  if ($allowed !== null) return $allowed;
  if (!empty($profile['role_id'])) {
    $allowed = findPermissionOverride($pdo, 'role_permissions', 'role_id', (string)$profile['role_id'], $code);
    if ($allowed !== null) return $allowed;
    $query = $pdo->prepare("SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=? AND p.code NOT LIKE 'page.%' LIMIT 1");
    $query->execute([$profile['role_id']]);
    if ($query->fetchColumn()) return false;
  }
  $defaults = [
    'accounts'=>['dashboard.view','vehicle.view','vehicle.update','import.order','import.purchase','import.sales','gate.inout','gate.pass','delivery.manage','reports.view','value.view'],
    'gate operator'=>['dashboard.view','gate.inout','gate.pass'],
    'security guard'=>['gate.inout'],
    'viewer'=>['dashboard.view','reports.view'],
    'owner'=>['dashboard.view','reports.view','value.view']
  ];
  return in_array($code, $defaults[strtolower((string)$profile['role_name'])] ?? [], true);
}

function loadBhilarewadiPermissionProfile(PDO $pdo, string $userId): ?array {
  $query = $pdo->prepare("SELECT up.role_id,up.location_id,up.location_ids,up.active,r.name role_name FROM user_profiles up LEFT JOIN roles r ON r.id=up.role_id WHERE up.id=? LIMIT 1");
  $query->execute([$userId]);
  $profile = $query->fetch();
  return $profile ?: null;
}

function canEditBhilarewadiDocuments(PDO $pdo, string $userId): bool {
  $profile = loadBhilarewadiPermissionProfile($pdo, $userId);
  if (!$profile || !(bool)$profile['active']) return false;
  if (strtolower((string)$profile['role_name']) === 'admin') return true;

  $locationIds = json_decode((string)($profile['location_ids'] ?? ''), true);
  if (!is_array($locationIds)) $locationIds = [];
  if (!empty($profile['location_id'])) $locationIds[] = $profile['location_id'];
  $locationIds = array_values(array_unique(array_filter(array_map('strval', $locationIds))));
  if (!$locationIds) return false;
  $placeholders = implode(',', array_fill(0, count($locationIds), '?'));
  $query = $pdo->prepare("SELECT 1 FROM locations WHERE id IN ($placeholders) AND LOWER(TRIM(location_name)) IN ('bhilarwadi','bhilarewadi') LIMIT 1");
  $query->execute($locationIds);
  if (!$query->fetchColumn()) return false;

  $allowed = findPermissionOverride($pdo, 'user_permissions', 'user_id', $userId, 'page.bhilarwadi-documents');
  if ($allowed === null && !empty($profile['role_id']))
    $allowed = findPermissionOverride($pdo, 'role_permissions', 'role_id', (string)$profile['role_id'], 'page.bhilarwadi-documents');
  return $allowed ?? effectivePermission($pdo, $profile, $userId, 'reports.view');
}

function canUploadBhilarewadiDocuments(PDO $pdo, string $userId): bool {
  $profile = loadBhilarewadiPermissionProfile($pdo, $userId);
  if (!$profile || !(bool)$profile['active']) return false;
  if (strtolower((string)$profile['role_name']) === 'admin') return true;
  return effectivePermission($pdo, $profile, $userId, 'gate.inout') || canEditBhilarewadiDocuments($pdo, $userId);
}
