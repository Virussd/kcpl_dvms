<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

require_once __DIR__ . '/db_connection.php';
require_once __DIR__ . '/bhilarewadi_permissions.php';
try {
  $pdo = connectDatabase();
} catch(Throwable $e){ respond(null, 'Database connection failed. Check api.php database settings.', 500); }

function respond($data=null,$error=null,$status=200,$count=null){
  http_response_code($status); echo json_encode(['data'=>$data,'error'=>$error?['message'=>$error]:null,'count'=>$count],JSON_UNESCAPED_UNICODE); exit;
}
function input(){ $raw=file_get_contents('php://input'); $j=json_decode($raw,true); return is_array($j)?$j:$_POST; }
function uuid(){ return sprintf('%04x%04x-%04x-%04x-%04x-%04x%04x%04x',random_int(0,65535),random_int(0,65535),random_int(0,65535),random_int(0,65535),random_int(0,65535),random_int(0,65535),random_int(0,65535),random_int(0,65535)); }
function me(){ return $_SESSION['kh_user'] ?? null; }
function isBhilarewadiLocationName($value){ return in_array(strtolower(trim((string)$value)),['bhilarwadi','bhilarewadi'],true); }
function requireLogin(){ if(!me()) respond(null,'Not authenticated.',401); }
function isAdmin(){ return me() && strtolower((string)(me()['role_name']??''))==='admin'; }
function hasUserPermission($pdo,$code){
  $st=$pdo->prepare("SELECT 1 FROM user_permissions up JOIN permissions p ON p.id=up.permission_id WHERE up.user_id=? AND p.code=? AND up.allowed=1 LIMIT 1");
  $st->execute([me()['id'],$code]);
  return (bool)$st->fetchColumn();
}
function hasEffectivePermission($pdo,$code){
  $userId=me()['id'] ?? null;
  if(!$userId) return false;

  $st=$pdo->prepare("SELECT up.allowed FROM user_permissions up JOIN permissions p ON p.id=up.permission_id WHERE up.user_id=? AND p.code=? LIMIT 1");
  $st->execute([$userId,$code]);
  $override=$st->fetchColumn();
  if($override!==false) return (bool)$override;

  $st=$pdo->prepare("SELECT up.role_id,r.name role_name FROM user_profiles up LEFT JOIN roles r ON r.id=up.role_id WHERE up.id=? LIMIT 1");
  $st->execute([$userId]);
  $profile=$st->fetch();
  if(!$profile) return false;

  if(!empty($profile['role_id'])){
    $st=$pdo->prepare("SELECT rp.allowed FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=? AND p.code=? LIMIT 1");
    $st->execute([$profile['role_id'],$code]);
    $roleOverride=$st->fetchColumn();
    if($roleOverride!==false) return (bool)$roleOverride;
  }

  $roleName=strtolower(trim((string)($profile['role_name'] ?? '')));
  $defaults=[
    'accounts'=>['dashboard.view','vehicle.view','vehicle.update','import.order','import.purchase','import.sales','gate.inout','gate.pass','delivery.manage','reports.view','value.view'],
    'gate operator'=>['dashboard.view','gate.inout','gate.pass'],
    'security guard'=>['gate.inout'],
    'viewer'=>['dashboard.view','reports.view'],
    'owner'=>['dashboard.view','reports.view','value.view'],
  ];

  return in_array($code,$defaults[$roleName] ?? [],true);
}
function pageChangeOverride($pdo,$page){
  $code='page.'.$page.'.change';
  $userId=me()['id']??null;
  $st=$pdo->prepare("SELECT up.allowed FROM user_permissions up JOIN permissions p ON p.id=up.permission_id WHERE up.user_id=? AND p.code=? LIMIT 1");
  $st->execute([$userId,$code]);
  $override=$st->fetchColumn();
  if($override!==false)return (bool)$override;
  $profile=$pdo->prepare("SELECT role_id FROM user_profiles WHERE id=? LIMIT 1");
  $profile->execute([$userId]);
  $roleId=$profile->fetchColumn();
  if(!$roleId)return null;
  $st=$pdo->prepare("SELECT rp.allowed FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=? AND p.code=? LIMIT 1");
  $st->execute([$roleId,$code]);
  $override=$st->fetchColumn();
  return $override===false?null:(bool)$override;
}
function canWriteGateMovements($pdo,$rows,$isBulk){
  if(isAdmin())return true;
  foreach($rows as $row){
    $gate=strtolower(trim((string)($row['gate_name']??'')));
    $page=isBhilarewadiLocationName($gate)?'bhilarwadi':'gate';
    if($isBulk)$page.='-bulk';
    $override=pageChangeOverride($pdo,$page);
    if($override!==null){if(!$override)return false;continue;}
    if(!hasEffectivePermission($pdo,'gate.inout'))return false;
  }
  return true;
}
function safeIdent($s){ if(!preg_match('/^[A-Za-z0-9_]+$/',$s)) throw new Exception('Invalid identifier'); return $s; }
function tableAllowed($t){
  static $a=['locations','roles','vehicles','gate_movements','deliveries','vehicle_timeline','import_batches','user_profiles','permissions','role_permissions','user_permissions','company_settings','system_settings','import_configuration','audit_logs',
  'dashboard_stock_summary','location_stock_report','model_stock_report','finance_stock_report','dealer_code_stock_report','aging_report','in_transit_report','pending_order_report','delivery_report','gate_movement_report'];
  return in_array($t,$a,true);
}
function rowFilters($q,&$params,$named=true){
  $where=[];$i=0;
  foreach(($q['filters']??[]) as $f){
    $col=safeIdent((string)$f[0]); $op=$f[1]??'eq'; $val=$f[2]??null; $p=$named ? ':p'.(++$i) : '?';
    if($op==='eq') {$where[]="`$col` = $p"; if($named){$params[$p]=$val;} else {$params[]=$val;}}
    elseif($op==='neq') {$where[]="`$col` <> $p"; if($named){$params[$p]=$val;} else {$params[]=$val;}}
    elseif($op==='ilike') {$where[]="LOWER(`$col`) LIKE LOWER($p)"; if($named){$params[$p]=$val;} else {$params[]=$val;}}
    elseif($op==='like') {$where[]="`$col` LIKE $p"; if($named){$params[$p]=$val;} else {$params[]=$val;}}
    elseif($op==='gte') {$where[]="`$col` >= $p"; if($named){$params[$p]=$val;} else {$params[]=$val;}}
    elseif($op==='lte') {$where[]="`$col` <= $p"; if($named){$params[$p]=$val;} else {$params[]=$val;}}
    elseif($op==='in'){ $vals=is_array($val)?$val:[]; if(!$vals){$where[]='1=0';}else{$pp=[];foreach($vals as $v){$x=$named?(':p'.(++$i)):'?';$pp[]=$x; if($named){$params[$x]=$v;} else {$params[]=$v;}} $where[]="`$col` IN(".implode(',',$pp).")";}}
    elseif($op==='is'){ $where[]=$val===null?"`$col` IS NULL":($val===true?"`$col` IS TRUE":"`$col` IS FALSE");}
    elseif($op==='not_is'){ $where[]=$val===null?"`$col` IS NOT NULL":($val===true?"`$col` IS NOT TRUE":"`$col` IS NOT FALSE");}
  }
  if(!empty($q['or'])) {
    $ors=[]; foreach($q['or'] as $o){ $col=safeIdent($o[0]); $p=$named ? ':p'.(++$i) : '?'; $ors[]="LOWER(`$col`) LIKE LOWER($p)"; if($named){$params[$p]=$o[1];} else {$params[]=$o[1];} }
    if($ors)$where[]='('.implode(' OR ',$ors).')';
  }
  return $where ? ' WHERE '.implode(' AND ',$where) : '';
}
function userLocationScope(PDO $pdo): ?array{
  if(isAdmin())return null;
  $st=$pdo->prepare("SELECT up.location_id,up.location_ids,up.all_locations,r.name role_name FROM user_profiles up LEFT JOIN roles r ON r.id=up.role_id WHERE up.id=? AND up.active=1 LIMIT 1");
  $st->execute([me()['id']]);$profile=$st->fetch();
  if(!$profile)return ['ids'=>[],'names'=>[]];
  if(!empty($profile['all_locations']))return null;
  $ids=json_decode((string)($profile['location_ids']??''),true);
  if(!is_array($ids))$ids=[];
  if(!empty($profile['location_id']))$ids[]=$profile['location_id'];
  $ids=array_values(array_unique(array_filter(array_map('strval',$ids),fn($id)=>$id!=='')));
  if(!$ids && strtolower(trim((string)($profile['role_name']??'')))==='gate operator'){
    $gateLocation=$pdo->prepare("SELECT id FROM locations WHERE LOWER(TRIM(location_name)) IN ('bhilarwadi','bhilarewadi') AND active=1 LIMIT 1");
    $gateLocation->execute();$gateId=$gateLocation->fetchColumn();
    if($gateId)$ids[]=(string)$gateId;
  }
  if(!$ids)return ['ids'=>[],'names'=>[]];
  $marks=implode(',',array_fill(0,count($ids),'?'));
  $locations=$pdo->prepare("SELECT location_name FROM locations WHERE id IN($marks)");
  $locations->execute($ids);
  $names=array_values(array_unique(array_filter(array_map(
    static fn($name)=>strtolower(trim((string)$name)),
    $locations->fetchAll(PDO::FETCH_COLUMN)
  ),fn($name)=>$name!=='')));
  return ['ids'=>$ids,'names'=>$names];
}
function scopedPlaceholders(array $values,array &$params,string $prefix): string{
  $placeholders=[];
  foreach($values as $index=>$value){
    $key=':'.$prefix.'_'.$index;
    $placeholders[]=$key;$params[$key]=$value;
  }
  return implode(',',$placeholders);
}
function vehicleLocationScopeSql(array $scope,array &$params,string $alias,string $prefix): string{
  $alias=$alias!==''?safeIdent($alias).'.':'';
  $conditions=[];
  if($scope['ids']){
    $ids=scopedPlaceholders($scope['ids'],$params,$prefix.'_id');
    $conditions[]=$alias.'location_id IN('.$ids.')';
  }
  if($scope['names']){
    $names=scopedPlaceholders($scope['names'],$params,$prefix.'_name');
    $conditions[]='LOWER(TRIM(COALESCE('.$alias.'delivery_location,\'\'))) IN('.$names.')';
    $names=scopedPlaceholders($scope['names'],$params,$prefix.'_sales');
    $conditions[]='LOWER(TRIM(COALESCE('.$alias.'sales_location,\'\'))) IN('.$names.')';
    $names=scopedPlaceholders($scope['names'],$params,$prefix.'_gate');
    $gm=$prefix.'_gm';$newer=$prefix.'_newer';
    $gmVehicle='(('.$gm.'.vehicle_id='.$alias.'id) OR ('.$gm.'.vehicle_id IS NULL AND '.$gm.'.vin='.$alias.'vin))';
    $newerVehicle='(('.$newer.'.vehicle_id='.$gm.'.vehicle_id) OR ('.$gm.'.vehicle_id IS NULL AND '.$newer.'.vehicle_id IS NULL AND '.$newer.'.vin='.$gm.'.vin))';
    $gmDate='COALESCE('.$gm.'.receipt_dt,DATE('.$gm.'.created_at))';
    $newerDate='COALESCE('.$newer.'.receipt_dt,DATE('.$newer.'.created_at))';
    $conditions[]='EXISTS (SELECT 1 FROM gate_movements '.$gm.' WHERE '.$gmVehicle.' AND LOWER(TRIM(COALESCE('.$gm.'.location_name,\'\'))) IN('.$names.') AND NOT EXISTS (
      SELECT 1 FROM gate_movements '.$newer.' WHERE '.$newerVehicle.' AND (
        '.$newerDate.'>'.$gmDate.' OR ('.$newerDate.'='.$gmDate.' AND ('.$newer.'.created_at>'.$gm.'.created_at OR ('.$newer.'.created_at='.$gm.'.created_at AND '.$newer.'.id>'.$gm.'.id))))))';
    if(in_array('bhilarwadi',$scope['names'],true)||in_array('bhilarewadi',$scope['names'],true)){
      $unassigned=$prefix.'_unassigned_move';
      $conditions[]='((LOWER(COALESCE('.$alias.'status,\'\')) LIKE \'%pending%\' OR LOWER(COALESCE('.$alias.'status,\'\')) LIKE \'%transit%\') AND '.$alias.'location_id IS NULL AND NOT EXISTS (
        SELECT 1 FROM gate_movements '.$unassigned.' WHERE (('.$unassigned.'.vehicle_id='.$alias.'id) OR ('.$unassigned.'.vehicle_id IS NULL AND '.$unassigned.'.vin='.$alias.'vin))))';
    }
  }
  return $conditions?'('.implode(' OR ',$conditions).')':'1=0';
}
function locationScopeSql(string $table,array $scope,array &$params,string $alias,string $prefix): ?string{
  $row=$alias!==''?safeIdent($alias).'.':'';
  if(in_array($table,['vehicles','aging_report','in_transit_report','pending_order_report'],true)){
    if(in_array($table,['vehicles'],true))return vehicleLocationScopeSql($scope,$params,$alias,$prefix);
    $conditions=[];
    if($scope['ids']){
      $ids=scopedPlaceholders($scope['ids'],$params,$prefix.'_id');
      $conditions[]=$row.'location_id IN('.$ids.')';
    }
    if($scope['names']){
      $names=scopedPlaceholders($scope['names'],$params,$prefix.'_delivery');
      $conditions[]='LOWER(TRIM(COALESCE('.$row.'delivery_location,\'\'))) IN('.$names.')';
      $names=scopedPlaceholders($scope['names'],$params,$prefix.'_sales');
      $conditions[]='LOWER(TRIM(COALESCE('.$row.'sales_location,\'\'))) IN('.$names.')';
    }
    return $conditions?'('.implode(' OR ',$conditions).')':'1=0';
  }
  if(in_array($table,['gate_movements','gate_movement_report'],true)){
    if(!$scope['names'])return '1=0';
    $names=scopedPlaceholders($scope['names'],$params,$prefix.'_movement');
    $priorNames=scopedPlaceholders($scope['names'],$params,$prefix.'_prior');
    $priorDate='COALESCE(prior_movement.receipt_dt,DATE(prior_movement.created_at))';
    $rowDate='COALESCE('.$row.'receipt_dt,DATE('.$row.'created_at))';
    $outFromAssigned='(UPPER(COALESCE('.$row.'movement_type,\'\'))=\'OUT\' AND EXISTS (
      SELECT 1 FROM gate_movements prior_movement
      WHERE ((prior_movement.vehicle_id IS NOT NULL AND prior_movement.vehicle_id='.$row.'vehicle_id)
        OR (prior_movement.vehicle_id IS NULL AND prior_movement.vin='.$row.'vin))
        AND UPPER(COALESCE(prior_movement.movement_type,\'\'))=\'IN\'
        AND LOWER(TRIM(COALESCE(prior_movement.location_name,\'\'))) IN('.$priorNames.')
        AND ('.$priorDate.'<'.$rowDate.' OR ('.$priorDate.'='.$rowDate.' AND prior_movement.created_at<='.$row.'created_at))))';
    return '(LOWER(TRIM(COALESCE('.$row.'location_name,\'\'))) IN('.$names.') OR '.$outFromAssigned.')';
  }
  if(in_array($table,['deliveries','delivery_report'],true)){
    $conditions=[];
    if($scope['names']){
      $column=$table==='delivery_report'?'location_name':'delivery_location';
      $names=scopedPlaceholders($scope['names'],$params,$prefix.'_delivery');
      $conditions[]='LOWER(TRIM(COALESCE('.$row.$column.',\'\'))) IN('.$names.')';
    }
    $vehicleParams=[];
    $vehicleScope=vehicleLocationScopeSql($scope,$vehicleParams,'v',$prefix.'_vehicle');
    $params=array_merge($params,$vehicleParams);
    $conditions[]=$row.'vehicle_id IN (SELECT v.id FROM vehicles v WHERE '.$vehicleScope.')';
    return $conditions?'('.implode(' OR ',$conditions).')':'1=0';
  }
  if($table==='vehicle_timeline'){
    $conditions=[];
    if($scope['names']){
      $names=scopedPlaceholders($scope['names'],$params,$prefix.'_timeline');
      $conditions[]='LOWER(TRIM(COALESCE('.$row.'location_name,\'\'))) IN('.$names.')';
    }
    $vehicleParams=[];
    $vehicleScope=vehicleLocationScopeSql($scope,$vehicleParams,'v',$prefix.'_vehicle');
    $params=array_merge($params,$vehicleParams);
    $conditions[]=$row.'vehicle_id IN (SELECT v.id FROM vehicles v WHERE '.$vehicleScope.')';
    return '('.implode(' OR ',$conditions).')';
  }
  if($table==='location_stock_report'){
    if(!$scope['names'])return '1=0';
    $names=scopedPlaceholders($scope['names'],$params,$prefix.'_location');
    return 'LOWER(TRIM(COALESCE('.$row.'location_name,\'\'))) IN('.$names.')';
  }
  if($table==='locations'){
    if(!$scope['ids'])return '1=0';
    $ids=scopedPlaceholders($scope['ids'],$params,$prefix.'_location_id');
    return $row.'id IN('.$ids.')';
  }
  if(in_array($table,['dashboard_stock_summary','model_stock_report','finance_stock_report','dealer_code_stock_report'],true))return '1=0';
  return null;
}
function selectCols($sel){
  if(!$sel || trim($sel)==='*') return '*';
  $out=[]; foreach(explode(',',$sel) as $part){
    $part=trim($part); if(!$part)continue;
    if(preg_match('/^([A-Za-z0-9_]+)\(([^)]*)\)$/',$part,$m)){ continue; } // nested relation handled after query
    if(!preg_match('/^[A-Za-z0-9_*]+$/',$part)) throw new Exception('Invalid select field');
    $out[]="`$part`";
  }
  return $out?implode(',',$out):'*';
}
function addNestedRoles(&$rows,$sel,$pdo){
  if(strpos((string)$sel,'roles(')===false)return;
  $ids=[];foreach($rows as $r)if(!empty($r['role_id']))$ids[$r['role_id']]=1;
  if(!$ids)return;
  $ph=[];$p=[];foreach(array_keys($ids) as $i=>$id){$k=':r'.$i;$ph[]=$k;$p[$k]=$id;}
  $st=$pdo->prepare("SELECT id,name,description FROM roles WHERE id IN(".implode(',',$ph).")");$st->execute($p);$roles=[];
  foreach($st as $r)$roles[$r['id']]=$r;
  foreach($rows as &$r)$r['roles']=$roles[$r['role_id']]??null;
}
function addNestedRelations(&$rows,$sel,$pdo){
  if(strpos((string)$sel,'permissions(')===false)return;
  $ids=[];foreach($rows as $r)if(!empty($r['permission_id']))$ids[$r['permission_id']]=1;
  if(!$ids)return;
  $ph=[];$p=[];foreach(array_keys($ids) as $i=>$id){$k=':x'.$i;$ph[]=$k;$p[$k]=$id;}
  $st=$pdo->prepare("SELECT id,code,name,description FROM permissions WHERE id IN(".implode(',',$ph).")");$st->execute($p);$map=[];
  foreach($st as $r)$map[$r['id']]=$r;
  foreach($rows as &$r)$r['permissions']=$map[$r['permission_id']]??null;
}
function audit($pdo,$action,$module,$entity,$id,$details=''){
  if(!me())return; $st=$pdo->prepare("INSERT INTO audit_logs(id,actor_id,actor_username,action,module,entity_type,entity_id,details) VALUES(?,?,?,?,?,?,?,?)");
  $m=me();$st->execute([uuid(),$m['id'],$m['username'],$action,$module,$entity,$id,is_string($details)?$details:json_encode($details)]);
}
function deleteGateMovementRows(PDO $pdo, ?array $movementIds=null){
  if($movementIds!==null){
    $movementIds=array_values(array_unique(array_filter(array_map('strval',$movementIds),fn($id)=>$id!=='')));
    if(!$movementIds)throw new Exception('Select at least one gate movement to delete.');
    if(count($movementIds)>3000)throw new Exception('Delete no more than 3000 gate movements at once.');
    $marks=implode(',',array_fill(0,count($movementIds),'?'));
    $st=$pdo->prepare("SELECT id,vehicle_id,vin FROM gate_movements WHERE id IN($marks)");
    $st->execute($movementIds);$movements=$st->fetchAll();
  }else{
    $movements=$pdo->query("SELECT id,vehicle_id,vin FROM gate_movements")->fetchAll();
  }
  $vehicleIds=[];$vehicleVins=[];
  foreach($movements as $movement){
    if(!empty($movement['vehicle_id']))$vehicleIds[(string)$movement['vehicle_id']]=true;
    if(!empty($movement['vin'])){
      $vin=strtoupper(preg_replace('/\s+/','',(string)$movement['vin']));
      if($vin!=='')$vehicleVins[$vin]=true;
    }
  }
  $vehicles=[];
  $vehicleSelect="SELECT id,vin,status,location_id,hmi_invoice_no,hmi_invoice_date,purchase_date,manual_purchase_entry,order_no,order_date FROM vehicles WHERE ";
  foreach(array_chunk(array_keys($vehicleIds),500) as $chunk){
    $marks=implode(',',array_fill(0,count($chunk),'?'));
    $st=$pdo->prepare($vehicleSelect."id IN($marks)");$st->execute($chunk);
    foreach($st->fetchAll() as $vehicle)$vehicles[$vehicle['id']]=$vehicle;
  }
  foreach(array_chunk(array_keys($vehicleVins),500) as $chunk){
    $marks=implode(',',array_fill(0,count($chunk),'?'));
    $st=$pdo->prepare($vehicleSelect."UPPER(REPLACE(COALESCE(vin,''),' ','')) IN($marks)");$st->execute($chunk);
    foreach($st->fetchAll() as $vehicle)$vehicles[$vehicle['id']]=$vehicle;
  }
  if($movementIds!==null){
    $marks=implode(',',array_fill(0,count($movementIds),'?'));
    $st=$pdo->prepare("DELETE FROM gate_movements WHERE id IN($marks)");$st->execute($movementIds);$deleted=$st->rowCount();
  }else{
    $deleted=$pdo->exec("DELETE FROM gate_movements");
  }
  $latestById=[];$latestByVin=[];$knownMovements=[];
  if($movementIds!==null){
    $collectHistory=function($sql,$values) use($pdo,&$latestById,&$latestByVin,&$knownMovements){
      foreach(array_chunk($values,500) as $chunk){
        if(!$chunk)continue;
        $marks=implode(',',array_fill(0,count($chunk),'?'));
        $st=$pdo->prepare(str_replace('{ids}',$marks,$sql));$st->execute($chunk);
        foreach($st->fetchAll() as $row){
          if(isset($knownMovements[$row['id']]))continue;
          $knownMovements[$row['id']]=true;
          if(!empty($row['vehicle_id'])&&!isset($latestById[(string)$row['vehicle_id']]))$latestById[(string)$row['vehicle_id']]=$row;
          $vin=strtoupper(preg_replace('/\s+/','',(string)($row['vin']??'')));
          if($vin!==''&&!isset($latestByVin[$vin]))$latestByVin[$vin]=$row;
        }
      }
    };
    $collectHistory("SELECT id,vehicle_id,vin,movement_type,location_name FROM gate_movements WHERE vehicle_id IN({ids}) ORDER BY created_at DESC,id DESC",array_keys($vehicleIds));
    $collectHistory("SELECT id,vehicle_id,vin,movement_type,location_name FROM gate_movements WHERE UPPER(REPLACE(COALESCE(vin,''),' ','')) IN({ids}) ORDER BY created_at DESC,id DESC",array_keys($vehicleVins));
  }
  $locationId=$pdo->prepare("SELECT id FROM locations WHERE LOWER(TRIM(location_name))=LOWER(TRIM(?)) LIMIT 1");
  $setIn=$pdo->prepare("UPDATE vehicles SET status='In Stock',location_id=COALESCE(?,location_id) WHERE id=?");
  $setOut=$pdo->prepare("UPDATE vehicles SET status='In Transit',location_id=NULL WHERE id=?");
  $setBack=$pdo->prepare("UPDATE vehicles SET status=?,location_id=NULL WHERE id=?");
  $restored=0;
  foreach($vehicles as $vehicle){
    $status=strtolower((string)($vehicle['status']??''));
    if(strpos($status,'tally')!==false||strpos($status,'bill')!==false||strpos($status,'deliver')!==false||strpos($status,'cancel')!==false||strpos($status,'allot')!==false)continue;
    $vin=strtoupper(preg_replace('/\s+/','',(string)($vehicle['vin']??'')));
    $movement=$latestById[(string)$vehicle['id']]??($vin!==''?($latestByVin[$vin]??null):null);
    if($movement && strtoupper((string)$movement['movement_type'])==='IN'){
      $location=null;
      if(!empty($movement['location_name'])){$locationId->execute([$movement['location_name']]);$location=$locationId->fetchColumn()?:null;}
      $setIn->execute([$location,$vehicle['id']]);
      $restored++;
      continue;
    }
    if($movement && strtoupper((string)$movement['movement_type'])==='OUT'){
      $setOut->execute([$vehicle['id']]);
      $restored++;
      continue;
    }
    $hasPurchase=!empty($vehicle['hmi_invoice_no'])||!empty($vehicle['hmi_invoice_date'])||!empty($vehicle['purchase_date'])||(int)($vehicle['manual_purchase_entry']??0)===1;
    $back=$hasPurchase?'In Transit':(!empty($vehicle['order_no'])||!empty($vehicle['order_date'])?'Pending Order':'In Transit');
    $setBack->execute([$back,$vehicle['id']]);
    $restored++;
  }
  return ['deleted'=>(int)$deleted,'vehicles_restored'=>$restored];
}

$action=$_GET['action']??'query'; $in=input();

try {
  if($action==='login'){
    $u=strtolower(preg_replace('/\s+/','',trim((string)($in['username']??''))));$pw=(string)($in['password']??'');
    $st=$pdo->prepare("SELECT up.*,r.name role_name FROM user_profiles up LEFT JOIN roles r ON r.id=up.role_id WHERE LOWER(up.username)=? LIMIT 1");$st->execute([$u]);$x=$st->fetch();
    if(!$x || !$x['active'] || !password_verify($pw,(string)$x['password_hash'])) respond(null,'Invalid username or password.',401);
    $_SESSION['kh_user']=['id'=>$x['id'],'username'=>$x['username'],'email'=>$x['email'],'full_name'=>$x['full_name'],'role_name'=>$x['role_name'],'active'=>true];
    respond(['user'=>$_SESSION['kh_user'],'session'=>['access_token'=>session_id(),'user'=>$_SESSION['kh_user']]]);
  }
  if($action==='logout'){session_destroy();respond(true);}
  if($action==='session'){respond(me()?['user'=>me(),'session'=>['access_token'=>session_id()]]:['user'=>null,'session'=>null]);}

  requireLogin();

  if($action==='dashboard_summary'){
    header('Cache-Control: private, max-age=30');
    $scope=userLocationScope($pdo);
    $scopeParams=[];
    $vehicleScopeSql='';
    if($scope!==null){
      $names=array_values(array_filter(array_map('strval',$scope['names']??[])));
      if(!$names)respond(['total_stock'=>0,'available_stock'=>0,'in_transit'=>0,'pending_order'=>0,'bill_not_delivered'=>0,'delivered'=>0,'arriving'=>0,'allotment'=>0]);
      $parts=[];
      foreach($names as $i=>$name){
        $key=':dashboard_location_'.$i;
        $parts[]="LOWER(TRIM(COALESCE(l.location_name,v.delivery_location,v.sales_location,'')))=$key";
        $scopeParams[$key]=strtolower($name);
      }
      $vehicleScopeSql=' AND ('.implode(' OR ',$parts).')';
    }
    $st=$pdo->prepare("SELECT
      COUNT(*) AS total_count,
      SUM(CASE WHEN LOWER(COALESCE(v.status,'')) LIKE '%in stock%' OR LOWER(COALESCE(v.status,'')) LIKE '%free stock%' THEN 1 ELSE 0 END) AS available_stock,
      SUM(CASE WHEN LOWER(COALESCE(v.status,'')) LIKE '%transit%' OR (COALESCE(v.manual_purchase_entry,0)=1 AND LOWER(COALESCE(v.status,'')) NOT LIKE '%stock%' AND LOWER(COALESCE(v.status,'')) NOT LIKE '%deliver%' AND LOWER(COALESCE(v.status,'')) NOT LIKE '%cancel%') THEN 1 ELSE 0 END) AS in_transit,
      SUM(CASE WHEN LOWER(COALESCE(v.status,'')) LIKE '%pending%' AND LOWER(COALESCE(v.order_status,'')) NOT LIKE '%cancel%' THEN 1 ELSE 0 END) AS pending_order,
      SUM(CASE WHEN LOWER(COALESCE(v.status,'')) LIKE '%tally%' OR LOWER(COALESCE(v.status,'')) LIKE '%not%deliver%' OR LOWER(COALESCE(v.status,'')) LIKE '%bill%' THEN 1 ELSE 0 END) AS bill_not_delivered,
      SUM(CASE WHEN LOWER(COALESCE(v.status,'')) LIKE '%deliver%' THEN 1 ELSE 0 END) AS delivered,
      SUM(CASE WHEN LOWER(COALESCE(v.status,'')) LIKE '%allot%' THEN 1 ELSE 0 END) AS allotment
      FROM vehicles v LEFT JOIN locations l ON l.id=v.location_id
      WHERE 1=1".$vehicleScopeSql);
    $st->execute($scopeParams);
    $row=$st->fetch() ?: [];
    $total=(int)($row['total_count']??0)-(int)($row['delivered']??0)-(int)($row['allotment']??0);
    respond([
      'total_stock'=>max(0,$total),
      'available_stock'=>(int)($row['available_stock']??0),
      'in_transit'=>(int)($row['in_transit']??0),
      'pending_order'=>(int)($row['pending_order']??0),
      'bill_not_delivered'=>(int)($row['bill_not_delivered']??0),
      'delivered'=>(int)($row['delivered']??0),
      'allotment'=>(int)($row['allotment']??0),
      'arriving'=>0
    ]);
  }

  if($action==='dashboard_gate_movements'){
    header('Cache-Control: private, no-store');
    $scope=userLocationScope($pdo);$scopeParams=[];
    $arrivalLocation=trim((string)($_GET['arrival_location']??''));
    $arrivalVehicleJoin='';$arrivalVehicleFields='';
    if($arrivalLocation!==''){
      if(!isAdmin()&&!hasEffectivePermission($pdo,'gate.inout'))respond(null,'Gate IN/OUT permission is required.',403);
      $arrivalKey=strtolower($arrivalLocation);
      if($arrivalKey==='*'){
        $scopeSql=" AND UPPER(COALESCE(gm.movement_type,''))='OUT'";
        if($scope!==null)$scopeSql.=" AND (".locationScopeSql('gate_movements',$scope,$scopeParams,'gm','dashboard_arrivals').")";
      }else{
        $bhilarwadiAccess=isBhilarewadiLocationName($arrivalKey)&&$scope!==null&&!empty($scope['names']);
        if($scope!==null&&!$bhilarwadiAccess&&!in_array($arrivalKey,$scope['names'],true))respond(null,'You do not have access to arrivals for this location.',403);
        $scopeSql=" AND UPPER(COALESCE(gm.movement_type,''))='OUT' AND LOWER(TRIM(COALESCE(gm.location_name,'')))=:arrival_location";
        $scopeParams[':arrival_location']=$arrivalKey;
      }
      $arrivalVehicleJoin=" LEFT JOIN vehicles arrival_vehicle ON arrival_vehicle.id=gm.vehicle_id";
      $arrivalVehicleFields=",arrival_vehicle.status AS vehicle_status,arrival_vehicle.delivery_date,arrival_vehicle.model,arrival_vehicle.stock_value,
        CASE WHEN EXISTS (SELECT 1 FROM deliveries arrival_delivery WHERE arrival_delivery.vehicle_id=arrival_vehicle.id AND arrival_delivery.delivery_report_imported=1) THEN 1 ELSE 0 END AS delivery_report_imported";
    }else{
      $scopeSql=$scope===null?'':" AND (".locationScopeSql('gate_movements',$scope,$scopeParams,'gm','dashboard_scope').")";
    }
    $sameVin="(gm.vin IS NOT NULL AND TRIM(gm.vin)<>'' AND UPPER(REPLACE(COALESCE(newer.vin,''),' ',''))=UPPER(REPLACE(gm.vin,' ','')))";
    $newerWins="(newer.created_at>gm.created_at OR (newer.created_at=gm.created_at AND (
      COALESCE(newer.receipt_dt,DATE(newer.created_at))>COALESCE(gm.receipt_dt,DATE(gm.created_at))
      OR (COALESCE(newer.receipt_dt,DATE(newer.created_at))=COALESCE(gm.receipt_dt,DATE(gm.created_at)) AND (
        (UPPER(COALESCE(newer.movement_type,''))='IN' AND UPPER(COALESCE(gm.movement_type,''))<>'IN')
        OR ((UPPER(COALESCE(newer.movement_type,''))='IN')=(UPPER(COALESCE(gm.movement_type,''))='IN') AND newer.id>gm.id)
      ))
    )))";
    $tieWins=str_replace('newer.','tie.',$newerWins);
    $priorInById="(SELECT COALESCE(NULLIF(prior.location_name,''),prior.gate_name)
      FROM gate_movements prior
      WHERE gm.vehicle_id IS NOT NULL AND gm.vehicle_id<>''
        AND prior.vehicle_id=gm.vehicle_id
        AND prior.movement_type='IN'
        AND (
          COALESCE(prior.receipt_dt,DATE(prior.created_at))<COALESCE(gm.receipt_dt,DATE(gm.created_at))
          OR (COALESCE(prior.receipt_dt,DATE(prior.created_at))=COALESCE(gm.receipt_dt,DATE(gm.created_at))
            AND prior.created_at<gm.created_at)
        )
      ORDER BY COALESCE(prior.receipt_dt,DATE(prior.created_at)) DESC,prior.created_at DESC,prior.id DESC
      LIMIT 1)";
    $priorInByVin="(SELECT COALESCE(NULLIF(prior.location_name,''),prior.gate_name)
      FROM gate_movements prior
      WHERE (gm.vehicle_id IS NULL OR gm.vehicle_id='')
        AND gm.vin IS NOT NULL AND TRIM(gm.vin)<>''
        AND UPPER(REPLACE(COALESCE(prior.vin,''),' ',''))=UPPER(REPLACE(gm.vin,' ',''))
        AND prior.movement_type='IN'
        AND (
          COALESCE(prior.receipt_dt,DATE(prior.created_at))<COALESCE(gm.receipt_dt,DATE(gm.created_at))
          OR (COALESCE(prior.receipt_dt,DATE(prior.created_at))=COALESCE(gm.receipt_dt,DATE(gm.created_at))
            AND prior.created_at<gm.created_at)
        )
      ORDER BY COALESCE(prior.receipt_dt,DATE(prior.created_at)) DESC,prior.created_at DESC,prior.id DESC
      LIMIT 1)";
    $movementColumns="gm.id,gm.vehicle_id,gm.vin,gm.vehicle_no,gm.engine_no,gm.location_name,gm.movement_type,gm.movement_reason,gm.receipt_dt,gm.gate_name,gm.created_at,COALESCE($priorInById,$priorInByVin,'') AS from_location";
    $latestByVehicle="SELECT $movementColumns
      FROM gate_movements gm
      INNER JOIN (
        SELECT vehicle_id,MAX(created_at) AS latest_created_at
        FROM gate_movements
        WHERE vehicle_id IS NOT NULL AND vehicle_id<>''
        GROUP BY vehicle_id
      ) latest ON latest.vehicle_id=gm.vehicle_id AND latest.latest_created_at=gm.created_at
      LEFT JOIN gate_movements tie ON tie.vehicle_id=gm.vehicle_id AND tie.created_at=gm.created_at AND $tieWins
      WHERE tie.id IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM gate_movements newer
          WHERE (newer.vehicle_id IS NULL OR newer.vehicle_id='')
            AND $sameVin AND $newerWins
        )";
    $latestByVin="SELECT $movementColumns
      FROM gate_movements gm
      WHERE (gm.vehicle_id IS NULL OR gm.vehicle_id='')
        AND NULLIF(TRIM(COALESCE(gm.vin,'')),'') IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM gate_movements newer
          WHERE $sameVin AND $newerWins
        )";
    $st=$pdo->prepare("SELECT gm.id,gm.vehicle_id,gm.vin,gm.vehicle_no,gm.engine_no,gm.location_name,gm.movement_type,gm.movement_reason,gm.receipt_dt,gm.gate_name,gm.created_at,gm.from_location
      $arrivalVehicleFields
      FROM ($latestByVehicle UNION ALL $latestByVin) gm
      $arrivalVehicleJoin
      WHERE 1=1
        $scopeSql
      ORDER BY gm.created_at DESC,gm.id DESC
      LIMIT 50000");
    $st->execute($scopeParams);
    respond($st->fetchAll());
  }

  if($action==='bulk_delivery'){
    if(!isAdmin() && !hasEffectivePermission($pdo,'delivery.bulk'))respond(null,'Bulk Delivery permission is required. Ask Admin to enable it for your role or user in Permissions.',403);
    $rows=$in['rows']??[];
    $defaultDate=(string)($in['delivery_date']??'');
    $defaultLocation=trim((string)($in['delivery_location']??''));
    if(!is_array($rows)||!count($rows)||count($rows)>200)throw new Exception('Provide between 1 and 200 vehicles.');
    $validDeliveryDate=static function($date){return preg_match('/^\d{4}-\d{2}-\d{2}$/',$date)&&checkdate((int)substr($date,5,2),(int)substr($date,8,2),(int)substr($date,0,4));};
    $normalizeLocation=static function($value){return strtolower(preg_replace('/\s+/u',' ',trim((string)$value)));};
    if($defaultDate!==''&&!$validDeliveryDate($defaultDate))throw new Exception('A valid default delivery date is required.');
    $deliveryRows=[];$ids=[];
    foreach($rows as $row){
      $id=trim((string)($row['vehicle_id']??''));$date=(string)($row['delivery_date']??$defaultDate);
      $location=trim((string)($row['delivery_location']??''))?:$defaultLocation;
      if($id==='')throw new Exception('Every row must have a vehicle ID.');
      if(!$validDeliveryDate($date))throw new Exception('A valid delivery date is required for every vehicle.');
      if($location==='')throw new Exception('A delivery location is required for every vehicle.');
      if(isBhilarewadiLocationName($location))throw new Exception('Delivery cannot be recorded at the Bhilarewadi stockyard.');
      $ids[]=$id;$deliveryRows[]=['id'=>$id,'date'=>$date,'location'=>$location];
    }
    if(count(array_unique($ids))!==count($ids))throw new Exception('Duplicate vehicle IDs were submitted.');
    $selectVehicle=$pdo->prepare("SELECT id,vin,status,tally_customer_name,finance_company,engine_no,model,variant,color,bill_no,team_leader,executive,location_id,sales_location FROM vehicles WHERE id=? FOR UPDATE");
    $existingDelivery=$pdo->prepare("SELECT 1 FROM deliveries WHERE vehicle_id=? LIMIT 1");
    $latestGateMovement=$pdo->prepare("SELECT movement_type,location_name,gate_name FROM gate_movements WHERE vehicle_id=? OR UPPER(REPLACE(COALESCE(vin,''),' ',''))=? ORDER BY COALESCE(receipt_dt,DATE(created_at)) DESC,created_at DESC LIMIT 1 FOR UPDATE");
    $vehicleLocation=$pdo->prepare("SELECT location_name FROM locations WHERE id=? LIMIT 1");
    $insertDelivery=$pdo->prepare("INSERT INTO deliveries(id,vehicle_id,delivery_no,delivery_date,customer_name,finance_company,delivery_location,engine_no,model,variant,color,bill_no,team_leader,executive) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
    $updateVehicle=$pdo->prepare("UPDATE vehicles SET status='Delivered',delivery_date=?,delivery_location=?,delivery_no=? WHERE id=?");
    $insertAutoOut=$pdo->prepare("INSERT INTO gate_movements(id,vehicle_id,vin,location_name,engine_no,variant,color,finance_bank,movement_type,movement_reason,receipt_dt,remarks,gate_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");
    $pdo->beginTransaction();
    try{
      foreach($deliveryRows as $deliveryRow){
        $id=$deliveryRow['id'];$date=$deliveryRow['date'];$location=$deliveryRow['location'];
        $selectVehicle->execute([$id]);$vehicle=$selectVehicle->fetch();
        if(!$vehicle)throw new Exception('Vehicle not found: '.$id);
        $status=strtolower((string)($vehicle['status']??''));
        $isBill=strpos($status,'tally')!==false||strpos($status,'bill')!==false||preg_match('/not[\s\-_\/]*deliver|undeliver/',$status);
        if(!$isBill)throw new Exception(($vehicle['vin']?:$id).' is not Tally Done or has already been delivered.');
        $existingDelivery->execute([$id]);
        if($existingDelivery->fetchColumn())throw new Exception(($vehicle['vin']?:$id).' already has a delivery record.');
        $latestGateMovement->execute([$id,strtoupper(preg_replace('/\s+/', '', (string)$vehicle['vin']))]);$movement=$latestGateMovement->fetch();
        if($movement && strtoupper((string)$movement['movement_type'])==='OUT')
          throw new Exception(($vehicle['vin']?:$id).' is currently OUT. Record an IN movement at its location before delivery.');
        $currentLocation=trim((string)($movement['location_name']??''));
        if($currentLocation===''&&$movement&&isBhilarewadiLocationName($movement['gate_name']??''))$currentLocation=trim((string)$movement['gate_name']);
        if($currentLocation===''&&!empty($vehicle['location_id'])){
          $vehicleLocation->execute([$vehicle['location_id']]);$currentLocation=trim((string)$vehicleLocation->fetchColumn());
        }
        if($currentLocation==='')$currentLocation=trim((string)($vehicle['sales_location']??''));
        if(isBhilarewadiLocationName($currentLocation))
          throw new Exception(($vehicle['vin']?:$id).' is at the Bhilarewadi stockyard. Delivery cannot be recorded there.');
        if($currentLocation==='')
          throw new Exception(($vehicle['vin']?:$id).' has no verified current location. Record an IN movement at the delivery location first.');
        if($normalizeLocation($currentLocation)!==$normalizeLocation($location))
          throw new Exception(($vehicle['vin']?:$id).' is currently at '.$currentLocation.'. Delivery Location must match its current location.');
        $deliveryNo=substr((string)$vehicle['vin'],-8);
        $insertDelivery->execute([uuid(),$id,$deliveryNo,$date,$vehicle['tally_customer_name'],$vehicle['finance_company'],$location,$vehicle['engine_no'],$vehicle['model'],$vehicle['variant'],$vehicle['color'],$vehicle['bill_no'],$vehicle['team_leader'],$vehicle['executive']]);
        $updateVehicle->execute([$date,$location,$deliveryNo,$id]);
        if($movement && strtoupper((string)$movement['movement_type'])==='IN'){
          $outLocation=trim((string)($movement['location_name']?:$movement['gate_name']));
          if($outLocation==='')throw new Exception(($vehicle['vin']?:$id).' has a latest IN movement without a location; delivery was not completed.');
          $insertAutoOut->execute([uuid(),$id,$vehicle['vin'],$outLocation,$vehicle['engine_no'],$vehicle['variant'],$vehicle['color'],$vehicle['finance_company'],'OUT','DELIVERY',$date,'Delivery','Branch']);
        }
      }
      $pdo->commit();
    }catch(Throwable $e){
      if($pdo->inTransaction())$pdo->rollBack();
      throw $e;
    }
    respond(['count'=>count($ids)]);
  }

  if($action==='query'){
    $t=safeIdent($in['table']??''); if(!tableAllowed($t))throw new Exception('Table not allowed');
    $params=[];$where=rowFilters($in,$params);
    $scope=userLocationScope($pdo);$scopeParams=[];
    $scopeSql=$scope===null?null:locationScopeSql($t,$scope,$scopeParams,'scope_row','query_scope');
    if($scopeSql!==null){
      $where.=($where?' AND ':' WHERE ')."(".$scopeSql.")";
      $params=array_merge($params,$scopeParams);
    }
    $from=" FROM `$t` AS scope_row";
    $sql='SELECT '.selectCols($in['select']??'*').$from.$where;
    $orders=[];foreach(($in['order']??[]) as $o){$c=safeIdent($o[0]);$orders[]="`$c` ".(!empty($o[1])?'DESC':'ASC');}
    if($orders)$sql.=' ORDER BY '.implode(', ',$orders);
    if(empty($in['order']) && in_array($t,['audit_logs','gate_movements','vehicle_timeline','import_batches'],true))$sql.=' ORDER BY created_at DESC';
    $count=null;
    if(!empty($in['want_count'])){$cs=$pdo->prepare("SELECT COUNT(*) c".$from.$where);$cs->execute($params);$count=(int)$cs->fetch()['c'];}
    if(isset($in['range'])){$a=max(0,(int)$in['range'][0]);$b=max($a,$in['range'][1]);$sql.=" LIMIT ".($b-$a+1)." OFFSET ".$a;}
    elseif(isset($in['limit']))$sql.=" LIMIT ".max(0,(int)$in['limit']);
    $st=$pdo->prepare($sql);$st->execute($params);$rows=$st->fetchAll();addNestedRoles($rows,$in['select']??'*',$pdo);addNestedRelations($rows,$in['select']??'*',$pdo);
    if(!empty($in['single'])){if(count($rows)!==1)respond(null,count($rows)?'Multiple rows returned':'No rows returned',count($rows)?406:404);$rows=$rows[0];}
    respond($rows,null,200,$count);
  }

  if($action==='insert' || $action==='upsert'){
    $t=safeIdent($in['table']);if(!tableAllowed($t))throw new Exception('Table not allowed');$rows=$in['rows'];if(isset($rows[0])===false)$rows=[$rows];$out=[];
    if($t==='gate_movements'&&!canWriteGateMovements($pdo,$rows,!empty($in['gate_bulk'])))respond(null,'Gate IN/OUT change permission is required for this option.',403);
    if($t==='deliveries' && count($rows)>1 && !isAdmin() && !hasEffectivePermission($pdo,'delivery.bulk'))respond(null,'Bulk Delivery permission is required. Ask Admin to enable it for your role or user in Permissions.',403);
    $gateInsertTransaction=$t==='gate_movements' && $action==='insert';
    if($gateInsertTransaction)$pdo->beginTransaction();
    if($t==='gate_movements' && $action==='insert'){
      $movementByVin=[];
      $lockVehicleByVin=$pdo->prepare("SELECT id,vin,status,manual_purchase_entry,order_status FROM vehicles WHERE UPPER(REPLACE(COALESCE(vin,''),' ',''))=? LIMIT 1 FOR UPDATE");
      $lockVehicleById=$pdo->prepare("SELECT id,vin,status,manual_purchase_entry,order_status FROM vehicles WHERE id=? FOR UPDATE");
      $latestByVin=$pdo->prepare("SELECT movement_type,location_name,gate_name FROM gate_movements WHERE UPPER(REPLACE(COALESCE(vin,''),' ',''))=? ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE");
      $hasDelivery=$pdo->prepare("SELECT 1 FROM deliveries WHERE vehicle_id=? LIMIT 1");
      $hasDeliveryMovement=$pdo->prepare("SELECT 1 FROM gate_movements WHERE (vehicle_id=? OR UPPER(REPLACE(COALESCE(vin,''),' ',''))=?) AND UPPER(COALESCE(movement_reason,''))='DELIVERY' LIMIT 1");
      foreach($rows as $index=>$row){
        $vin=strtoupper(preg_replace('/\s+/', '', (string)($row['vin']??'')));
        $movement=strtoupper(trim((string)($row['movement_type']??'')));
        if(!in_array($movement,['IN','OUT'],true))continue;
        if($vin==='')throw new Exception('A VIN from Vehicle Stock is required for every gate movement.');
        if(!empty($row['vehicle_id'])){
          $lockVehicleById->execute([$row['vehicle_id']]);
          $vehicle=$lockVehicleById->fetch();
          if(!$vehicle || strtoupper(preg_replace('/\s+/', '', (string)$vehicle['vin']))!==$vin)
            throw new Exception($vin.' is not a matching vehicle in Vehicle Stock. Add or select the stock vehicle before recording IN / OUT.');
        }else{
          $lockVehicleByVin->execute([$vin]);
          $vehicle=$lockVehicleByVin->fetch();
          if(!$vehicle)throw new Exception($vin.' is not in Vehicle Stock. Add it to stock before recording IN / OUT.');
        }
        $status=strtolower((string)($vehicle['status']??''));
        $isDelivered=!preg_match('/not[\s\-_\/]*deliver|undeliver/',$status)&&strpos($status,'deliver')!==false;
        if($isDelivered){
          $hasDelivery->execute([$vehicle['id']]);$hasDeliveryRecord=(bool)$hasDelivery->fetchColumn();
          $hasDeliveryMovement->execute([$vehicle['id'],$vin]);$alreadyHasDeliveryMovement=(bool)$hasDeliveryMovement->fetchColumn();
          $isDeliveryExit=$movement==='OUT'
            && strtoupper(trim((string)($row['movement_reason']??'')))==='DELIVERY'
            && $hasDeliveryRecord
            && !$alreadyHasDeliveryMovement;
          if(!$isDeliveryExit)throw new Exception($vin.' is already Delivered. No further vehicle IN/OUT movements are allowed.');
        }
        $hasStockStatus=(bool)preg_match('/in\s*stock|free\s*stock|\bstock\b/',$status);
        $manualPurchase=(int)($vehicle['manual_purchase_entry']??0)===1&&!$hasStockStatus&&!preg_match('/deliver|cancel/',$status);
        $isTransit=!preg_match('/cancel/',$status)
          && !(strpos($status,'pending')!==false&&preg_match('/cancel/i',(string)($vehicle['order_status']??'')))
          && strpos($status,'tally')===false
          && !preg_match('/not[\s\-_\/]*deliver|undeliver/',$status)
          && strpos($status,'deliver')===false
          && strpos($status,'arriv')===false
          && strpos($status,'pending')===false
          && (strpos($status,'transit')!==false||$manualPurchase);
        if($isTransit&&!(isBhilarewadiLocationName($row['gate_name']??'')
          &&isBhilarewadiLocationName($row['location_name']??'')
          &&$movement==='IN'))
          throw new Exception($vin.' is In Transit. First record IN at Bhilarewadi; no other IN/OUT movement is allowed before that.');
        $rows[$index]['vehicle_id']=$vehicle['id'];
        $rows[$index]['vin']=$vehicle['vin'];
        $key='vin:'.$vin;
        if(!array_key_exists($key,$movementByVin)){
          $latestByVin->execute([$vin]);
          $movementByVin[$key]=$latestByVin->fetch();
        }
        $last=$movementByVin[$key];
        if($last && strtoupper((string)$last['movement_type'])===$movement){
          $location=$last['location_name']?:($last['gate_name']?:'a location');
          throw new Exception($vin." is already ".$movement." at ".$location.". Record an ".($movement==='IN'?'OUT':'IN')." movement before another ".$movement.'.');
        }
        $movementByVin[$key]=['movement_type'=>$movement,'location_name'=>$row['location_name']??null,'gate_name'=>$row['gate_name']??null];
      }
    }
    $conflictKey = null;
    if($action==='upsert' && !empty($in['onConflict'])){
      $conflictKey = implode(',', array_map('trim', explode(',', (string)$in['onConflict'])));
      if($conflictKey !== ''){ $conflictKey = preg_replace('/\s+/', '', $conflictKey); }
      if($conflictKey === ''){ $conflictKey = null; }
    }
    foreach($rows as $row){
      if(in_array($t,['role_permissions','user_permissions'],true)){
        $keys=$t==='role_permissions'?['role_id','permission_id']:['user_id','permission_id'];
        foreach($keys as $key) if(!isset($row[$key])) throw new Exception('Missing composite key: '.$key);
        if($action==='upsert'){
          $chk=$pdo->prepare("SELECT 1 FROM `$t` WHERE `{$keys[0]}`=? AND `{$keys[1]}`=? LIMIT 1");$chk->execute([$row[$keys[0]],$row[$keys[1]]]);
          if($chk->fetchColumn()){
            $sets=[];$vals=[];foreach($row as $k=>$v){if(in_array($k,$keys,true))continue;$sets[]='`'.safeIdent($k).'`=?';$vals[]=$v;}
            if($sets){$vals[]=$row[$keys[0]];$vals[]=$row[$keys[1]];$st=$pdo->prepare("UPDATE `$t` SET ".implode(',',$sets)." WHERE `{$keys[0]}`=? AND `{$keys[1]}`=?");$st->execute($vals);}
            $out[]=$row;continue;
          }
        }
        $cols=[];$ph=[];$vals=[];foreach($row as $k=>$v){$cols[]=safeIdent($k);$ph[]='?';$vals[]=(is_array($v)||is_object($v)?json_encode($v):$v);}
        $st=$pdo->prepare("INSERT INTO `$t` (`".implode('`,`',$cols)."`) VALUES(".implode(',',$ph).")");$st->execute($vals);$out[]=$row;continue;
      }
      $matchColumn = null;
      $matchValue = null;
      if($action==='upsert'){
        if($conflictKey){
          $keys = array_values(array_filter(array_map('trim', explode(',', $conflictKey)), fn($v) => $v !== ''));
          if(count($keys) === 1){
            $matchColumn = safeIdent($keys[0]);
            if(array_key_exists($keys[0], $row) && $row[$keys[0]] !== null && $row[$keys[0]] !== ''){$matchValue = $row[$keys[0]];}
          }
        }
        if(!$matchColumn && isset($row['id']) && $row['id']){ $matchColumn = 'id'; $matchValue = $row['id']; }
      }
      if($action==='upsert' && $matchColumn && $matchValue !== null){
        $chk=$pdo->prepare("SELECT 1 FROM `$t` WHERE `$matchColumn`=? LIMIT 1");$chk->execute([$matchValue]);
        if($chk->fetchColumn()){
          $sets=[];$vals=[];foreach($row as $k=>$v){if($k==='id' && $matchColumn !== 'id')continue;$sets[]='`'.safeIdent($k).'`=?';$vals[]=(is_array($v)||is_object($v)?json_encode($v):$v);}
          if($sets){$vals[]=$matchValue;$st=$pdo->prepare("UPDATE `$t` SET ".implode(',',$sets)." WHERE `$matchColumn`=?");$st->execute($vals);}
          $out[]=$row;continue;
        }
      }
      if(!isset($row['id'])||!$row['id'])$row['id']=uuid();
      $cols=[];$ph=[];$vals=[];foreach($row as $k=>$v){$cols[]=safeIdent($k);$ph[]='?';$vals[]=(is_array($v)||is_object($v)?json_encode($v):$v);}
      $st=$pdo->prepare("INSERT INTO `$t` (`".implode('`,`',$cols)."`) VALUES(".implode(',',$ph).")");$st->execute($vals);$out[]=$row;
      if($t==='gate_movements' && strtoupper((string)($row['movement_type']??''))==='IN' && !empty($row['vehicle_id'])){
        $loc=null;if(!empty($row['location_name'])){$q=$pdo->prepare("SELECT id FROM locations WHERE LOWER(location_name)=LOWER(?) LIMIT 1");$q->execute([$row['location_name']]);$loc=$q->fetchColumn();}
        $q=$pdo->prepare("UPDATE vehicles SET status=CASE WHEN LOWER(COALESCE(status,'')) LIKE '%transit%' OR LOWER(COALESCE(status,'')) LIKE '%stock%' THEN 'In Stock' ELSE status END,location_id=CASE WHEN LOWER(COALESCE(status,'')) LIKE '%transit%' OR LOWER(COALESCE(status,'')) LIKE '%stock%' THEN COALESCE(?,location_id) ELSE location_id END WHERE id=?");$q->execute([$loc,$row['vehicle_id']]);
      }
    }
    if($gateInsertTransaction)$pdo->commit();
    respond($out);
  }

  if($action==='update' || $action==='delete'){
    $t=safeIdent($in['table']);if(!tableAllowed($t))throw new Exception('Table not allowed');$params=[];$where=rowFilters($in,$params,false);
    if(!$where)throw new Exception('A filter is required');
    if($action==='update' && $t==='gate_movements'){
      $documentFields=['photo_front','photo_chassis_no','photo_chassis_plate','photo_form22','photo_cng_cert','photo_cng_kit','photo_ecu','photo_right_side_qr','tyre_serial_1','tyre_serial_2','tyre_serial_3','tyre_serial_4','ev_battery_no'];
      $patch=$in['patch']??[];$documentPatch=array_intersect(array_keys($patch),$documentFields);
      if($documentPatch){
        $userId=(string)(me()['id']??'');
        $profile=loadBhilarewadiPermissionProfile($pdo,$userId);
        $gateEdit=isAdmin()||($profile&&effectivePermission($pdo,$profile,$userId,'gate.inout'));
        $documentEdit=canEditBhilarewadiDocuments($pdo,$userId);
        if(!$gateEdit&&!$documentEdit)throw new Exception('Bhilarewadi document permission is required.');
        if(!$gateEdit){
          if(array_diff(array_keys($patch),$documentFields))throw new Exception('Bhilarewadi document users can update document fields only.');
          $check=$pdo->prepare("SELECT gate_name,movement_type FROM `$t`".$where);$check->execute($params);$targets=$check->fetchAll();
          $invalidTarget=false;
          foreach($targets as $target)if(!isBhilarewadiLocationName($target['gate_name'])||strtoupper((string)$target['movement_type'])!=='IN'){$invalidTarget=true;break;}
          if(!$targets||$invalidTarget)
            throw new Exception('Bhilarewadi document users can update Bhilarewadi IN records only.');
        }
      }
    }
    if($action==='delete'){
      $deletedRows=[];
      if(!empty($in['select'])){ $q=$pdo->prepare("SELECT ".selectCols($in['select'])." FROM `$t`".$where);$q->execute($params);$deletedRows=$q->fetchAll(); }
      $st=$pdo->prepare("DELETE FROM `$t`".$where);$st->execute($params);respond(!empty($in['select'])?$deletedRows:['count'=>$st->rowCount()]);
    }
    $sets=[];$vals=[];foreach(($in['patch']??[]) as $k=>$v){$sets[]='`'.safeIdent($k).'`=?';$vals[]=is_array($v)?json_encode($v):$v;}$sql="UPDATE `$t` SET ".implode(',',$sets).$where;
    $st=$pdo->prepare($sql);$st->execute(array_merge($vals,$params));
    if(!empty($in['select'])){ $q=$pdo->prepare("SELECT ".selectCols($in['select'])." FROM `$t`".$where);$q->execute($params);respond($q->fetchAll()); }
    respond(['count'=>$st->rowCount()]);
  }

  if($action==='rpc'){
    $fn=$in['fn'];$a=$in['args']??[];
    if($fn==='get_login_email'){ $st=$pdo->prepare("SELECT email FROM user_profiles WHERE LOWER(username)=LOWER(?) AND active=1 LIMIT 1");$st->execute([$a['p_username']??'']);respond($st->fetchColumn()?:null); }
    if($fn==='verify_admin_user'){ $st=$pdo->prepare("SELECT 1 FROM user_profiles up JOIN roles r ON r.id=up.role_id WHERE up.id=? AND up.active=1 AND LOWER(r.name)='admin'");$st->execute([$a['p_user_id']??'']);respond((bool)$st->fetchColumn());}
    if($fn==='current_user_location_id'){respond(me()['location_id']??null);}
    if($fn==='remove_delivery_entry'){
      if(!isAdmin()&&!hasEffectivePermission($pdo,'delivery.manage'))throw new Exception('Delivery Management permission is required.');
      $vehicleId=trim((string)($a['vehicle_id']??''));
      if($vehicleId==='')throw new Exception('Vehicle ID is required.');
      $pdo->beginTransaction();
      try{
        $vehicleQuery=$pdo->prepare("SELECT id,vin FROM vehicles WHERE id=? FOR UPDATE");$vehicleQuery->execute([$vehicleId]);$vehicle=$vehicleQuery->fetch();
        if(!$vehicle)throw new Exception('Vehicle not found.');
        $movementQuery=$pdo->prepare("SELECT id FROM gate_movements WHERE vehicle_id=? AND UPPER(COALESCE(movement_type,''))='OUT' AND UPPER(COALESCE(movement_reason,''))='DELIVERY' AND remarks IN (?,?) ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE");
        $movementQuery->execute([$vehicleId,'Delivery','Automatically created when delivery was completed.']);$movementId=$movementQuery->fetchColumn();
        $deliveryDelete=$pdo->prepare("DELETE FROM deliveries WHERE vehicle_id=?");$deliveryDelete->execute([$vehicleId]);$deletedDeliveries=$deliveryDelete->rowCount();
        $deletedMovements=0;
        if($movementId!==false){$movementDelete=$pdo->prepare("DELETE FROM gate_movements WHERE id=?");$movementDelete->execute([$movementId]);$deletedMovements=$movementDelete->rowCount();}
        $vehicleUpdate=$pdo->prepare("UPDATE vehicles SET status='Tally Done',delivery_no=NULL,delivery_date=NULL,delivery_location=NULL WHERE id=?");$vehicleUpdate->execute([$vehicleId]);
        audit($pdo,'DELETE_DELIVERY','delivery','vehicles',$vehicleId,['vin'=>$vehicle['vin'],'back'=>'Tally Done','gate_movements_removed'=>$deletedMovements]);
        $pdo->commit();
      }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
      respond(['back'=>'Tally Done','deliveries_removed'=>$deletedDeliveries,'gate_movements_removed'=>$deletedMovements]);
    }
    if($fn==='reset_gate_movements'){
      if(!isAdmin())throw new Exception('Only Admin can reset gate movements');
      $pdo->beginTransaction();
      try{
        $result=deleteGateMovementRows($pdo);
        $pdo->commit();
      }catch(Throwable $e){
        if($pdo->inTransaction())$pdo->rollBack();
        throw $e;
      }
      respond($result);
    }
    if($fn==='delete_gate_movements'){
      if(!isAdmin())throw new Exception('Only Admin can delete gate movements');
      $ids=$a['ids']??[];
      if(!is_array($ids))throw new Exception('Gate movement IDs must be a list.');
      $pdo->beginTransaction();
      try{
        $result=deleteGateMovementRows($pdo,$ids);
        $pdo->commit();
      }catch(Throwable $e){
        if($pdo->inTransaction())$pdo->rollBack();
        throw $e;
      }
      respond($result);
    }
    if($fn==='gate_destination_locations'){
      $st=$pdo->query("SELECT location_name FROM locations WHERE active=1 ORDER BY location_name");respond($st->fetchAll());
    }
    if($fn==='update_my_profile'){
      $u=strtolower(preg_replace('/\s+/','',trim((string)($a['p_username']??''))));$n=trim((string)($a['p_full_name']??''));if(strlen($u)<3||$n==='')throw new Exception('Username and name are required');
      $st=$pdo->prepare("UPDATE user_profiles SET username=?,full_name=? WHERE id=?");$st->execute([$u,$n,me()['id']]);$_SESSION['kh_user']['username']=$u;$_SESSION['kh_user']['full_name']=$n;
      $st=$pdo->prepare("SELECT up.*,r.name role_name FROM user_profiles up LEFT JOIN roles r ON r.id=up.role_id WHERE up.id=?");$st->execute([me()['id']]);respond($st->fetch());
    }
    if($fn==='delete_user_account'){if(!isAdmin())throw new Exception('Only Admin can delete users');$id=$a['target_user_id']??'';if($id===me()['id'])throw new Exception('You cannot delete yourself');$st=$pdo->prepare("DELETE FROM user_profiles WHERE id=?");$st->execute([$id]);respond($st->rowCount()>0);}
    if($fn==='gate_in_makes_stock'){respond(true);}
    throw new Exception('Unsupported RPC: '.$fn);
  }

  if($action==='update_self_password'){
    $new=(string)($in['new_password']??'');
    if(strlen($new)<6) throw new Exception('Password must be at least 6 characters');
    $st=$pdo->prepare("UPDATE user_profiles SET password_hash=?,password_display=? WHERE id=?");$st->execute([password_hash($new,PASSWORD_DEFAULT),$new,me()['id']]);respond(true);
  }

  if($action==='create_user' || $action==='update_user_credentials'){
    if(!isAdmin())throw new Exception('Only Admin can manage users');
    $id=$in['id']??uuid();
    if($action==='create_user'){
      $u=strtolower(preg_replace('/\s+/','',trim((string)$in['username'])));$hash=password_hash((string)$in['password'],PASSWORD_DEFAULT);
      $allLocations=!empty($in['all_locations']);
      $locationIds=$in['location_ids']??[];
      if(!is_array($locationIds))throw new Exception('Location assignments must be a list.');
      foreach($locationIds as $locationId)if(!is_string($locationId)&&!is_numeric($locationId))throw new Exception('Each location assignment must be an ID.');
      $locationIds=array_values(array_unique(array_filter(array_map(static fn($value)=>trim((string)$value),$locationIds))));
      if(!$allLocations&&!$locationIds&&!empty($in['location_id']))$locationIds=[(string)$in['location_id']];
      if($allLocations)$locationIds=[];
      if($locationIds){
        $marks=implode(',',array_fill(0,count($locationIds),'?'));
        $check=$pdo->prepare("SELECT COUNT(*) FROM locations WHERE id IN ($marks)");$check->execute($locationIds);
        if((int)$check->fetchColumn()!==count($locationIds))throw new Exception('One or more selected locations do not exist.');
      }
      $requestedDefault=(string)($in['location_id']??'');
      if(!$allLocations&&$requestedDefault!==''&&!in_array($requestedDefault,$locationIds,true))throw new Exception('The default location must be one of the selected locations.');
      $primaryLocation=$allLocations?null:($requestedDefault!==''?$requestedDefault:($locationIds[0]??null));
      $st=$pdo->prepare("INSERT INTO user_profiles(id,username,full_name,email,password_hash,password_display,role_id,location_id,location_ids,all_locations,active) VALUES(?,?,?,?,?,?,?,?,?,?,?)");
      $st->execute([$id,$u,$in['full_name']??'',strtolower($in['email']??''),$hash,$in['password']??'',$in['role_id']??null,$primaryLocation,json_encode($locationIds),$allLocations,$in['active']!=='false']);
      respond(['user'=>['id'=>$id,'username'=>$u]]);
    } else {
      $sets=[];$vals=[];foreach(['password','email','username','full_name','role_id','location_id','location_ids','active','all_locations'] as $k)if(array_key_exists($k,$in)){ $sets[]='`'.safeIdent($k==='password'?'password_hash':$k).'`=?';$vals[]=$k==='password'?password_hash((string)$in[$k],PASSWORD_DEFAULT):($k==='location_ids'?json_encode($in[$k]):$in[$k]);}
      if(isset($in['password'])){$sets[]='password_display=?';$vals[]=$in['password'];}$vals[]=$in['user_id']??$id;$st=$pdo->prepare("UPDATE user_profiles SET ".implode(',',$sets)." WHERE id=?");$st->execute($vals);respond(true);
    }
  }
} catch(Throwable $e){ if(isset($pdo)&&$pdo instanceof PDO&&$pdo->inTransaction())$pdo->rollBack(); respond(null,$e->getMessage(),400); }
?>