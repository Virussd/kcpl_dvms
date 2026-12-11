<?php
declare(strict_types=1);
session_start();

// Keep documents outside public web access. Access only through this authenticated endpoint.
$root = __DIR__ . DIRECTORY_SEPARATOR . 'private_bhilarewadi_docs';
function fail(int $status, string $message): void {
  http_response_code($status); header('Content-Type: application/json; charset=utf-8');
  echo json_encode(['error'=>$message], JSON_UNESCAPED_UNICODE); exit;
}
if (!is_dir($root) && !mkdir($root, 0750, true)) fail(500, 'Could not create private document folder.');
$action = $_GET['action'] ?? '';
if (empty($_SESSION['kh_user'])) fail(401, 'Please log in to the DVMS first.');
function safePart(string $s): string {
  $s = trim($s);
  if ($s === '' || $s === '.' || $s === '..') fail(400, 'Invalid file path.');
  $s = preg_replace('/[^A-Za-z0-9_-]/', '_', $s);
  if ($s === '') fail(400, 'Invalid file name.');
  return $s;
}
function targetPath(string $root, string $relative): string {
  $parts = explode('/', str_replace('\\', '/', $relative));
  if (count($parts) !== 2) fail(400, 'Invalid document path.');
  $dir = safePart($parts[0]); $file = basename($parts[1]);
  if (!preg_match('/^[A-Za-z0-9_-]+\.(jpg|pdf)$/i', $file)) fail(400, 'Invalid document file name.');
  return $root . DIRECTORY_SEPARATOR . $dir . DIRECTORY_SEPARATOR . $file;
}
if ($action === 'upload') {
  if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail(405, 'POST required.');
  try {
    require_once __DIR__ . '/db_connection.php';
    require_once __DIR__ . '/bhilarewadi_permissions.php';
    $pdo = connectDatabase();
  } catch (Throwable $e) {
    fail(500, 'Could not verify Bhilarewadi document permissions.');
  }
  try {
    $canEdit = canUploadBhilarewadiDocuments($pdo, (string)($_SESSION['kh_user']['id'] ?? ''));
  } catch (Throwable $e) {
    fail(500, 'Could not verify Bhilarewadi document permissions.');
  }
  if (!$canEdit)
    fail(403, 'Admin or a user assigned to Bhilarewadi with document permission is required.');
  $chassis = safePart((string)($_POST['chassis'] ?? ''));
  $base = safePart((string)($_POST['base'] ?? ''));
  if (!isset($_FILES['photo'], $_FILES['pdf'])) fail(400, 'Both photo and PDF are required.');
  $dir = $root . DIRECTORY_SEPARATOR . $chassis;
  if (!is_dir($dir) && !mkdir($dir, 0750, true)) fail(500, 'Could not create chassis folder.');
  $items = [
    ['photo', $dir . DIRECTORY_SEPARATOR . $base . '.jpg', 'image/jpeg'],
    ['pdf', $dir . DIRECTORY_SEPARATOR . $base . '.pdf', 'application/pdf']
  ];
  foreach ($items as [$key, $dest, $mime]) {
    $f = $_FILES[$key];
    if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) fail(400, 'Upload failed for ' . $key . '.');
    if (($f['size'] ?? 0) > 5 * 1024 * 1024) fail(413, 'Each file must be 5 MB or smaller.');
    $detected = (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
    if ($detected !== $mime) fail(415, 'Invalid file type for ' . $key . '.');
    if (!move_uploaded_file($f['tmp_name'], $dest)) fail(500, 'Could not save ' . $key . ' to cPanel.');
  }
  header('Content-Type: application/json; charset=utf-8');
  echo json_encode(['data'=>['path'=>$chassis . '/' . $base . '.jpg'], 'error'=>null]); exit;
}
if ($action === 'file') {
  $relative = (string)($_GET['path'] ?? '');
  $file = targetPath($root, $relative);
  if (!is_file($file)) fail(404, 'File not found. It may be an older Supabase file.');
  $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
  header('Content-Type: ' . ($ext === 'pdf' ? 'application/pdf' : 'image/jpeg'));
  header('X-Content-Type-Options: nosniff');
  header('Content-Length: ' . filesize($file));
  header('Content-Disposition: inline; filename="' . basename($file) . '"');
  readfile($file); exit;
}
fail(400, 'Unsupported action.');
?>
