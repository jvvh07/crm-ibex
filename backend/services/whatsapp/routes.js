'use strict';
const { createAuthenticator, httpError } = require('../scraper/auth');
const { createWhatsappRepository } = require('./repository');
const { validateUpload } = require('./media');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TYPES = new Set(['text','image','gif','sticker','video','audio','document','location','contact','reaction']);
function uuid(value, label = 'ID') { if (!UUID.test(String(value || ''))) throw httpError(400, `${label} inválido.`); return String(value).toLowerCase(); }
function limit(req, fallback) { const value = req.query.limit == null ? fallback : Number(req.query.limit); if (!Number.isInteger(value) || value < 1 || value > 100) throw httpError(400, 'Limite inválido.'); return value; }

function installWhatsappRoutes(app, options = {}) {
  const authenticate = options.authenticate || createAuthenticator();
  const repositoryFactory = options.repositoryFactory || (auth => createWhatsappRepository(auth));
  const sessions = options.sessions || null;
  const statusClient = options.statusClient || null;
  const guarded = (permission, handler) => async (req, res, next) => { try { const auth = await authenticate(req, { permission }); if (!auth?.userId || !auth?.teamId || !auth?.db) throw httpError(401, 'Sessão inválida.'); req.whatsapp = { ...auth, repository: repositoryFactory(auth) }; await handler(req, res); } catch (error) { next(error); } };
  const route = (method, path, permission, handler) => app[method](path, guarded(permission, handler));

  route('get','/api/whatsapp/teams','whatsapp.read',async(req,res)=>res.json(await req.whatsapp.repository.listTeams()));
  route('post','/api/whatsapp/teams','whatsapp.manage',async(req,res)=>{ const name=String(req.body?.name||'').trim(); if(!name||name.length>120)throw httpError(400,'Nome inválido.'); res.status(201).json(await req.whatsapp.repository.createTeam({name,description:String(req.body?.description||'').slice(0,2000)})); });
  route('get','/api/whatsapp/teams/:id/members','whatsapp.read',async(req,res)=>res.json(await req.whatsapp.repository.listMembers(uuid(req.params.id))));
  route('post','/api/whatsapp/teams/:id/members','whatsapp.manage',async(req,res)=>{ const userId=uuid(req.body?.userId,'Usuário'); const role=req.body?.role||'agent'; if(!['manager','agent'].includes(role))throw httpError(400,'Cargo inválido.'); res.status(201).json(await req.whatsapp.repository.addMember({whatsappTeamId:uuid(req.params.id),userId,role,canManageConnections:!!req.body?.canManageConnections,canSend:req.body?.canSend!==false})); });
  route('delete','/api/whatsapp/teams/:id/members/:userId','whatsapp.manage',async(req,res)=>{ await req.whatsapp.repository.removeMember(uuid(req.params.id),uuid(req.params.userId)); res.status(204).end(); });
  route('get','/api/whatsapp/teams/:id/signatures','whatsapp.read',async(req,res)=>res.json(await req.whatsapp.repository.listSignatures(uuid(req.params.id))));
  route('put','/api/whatsapp/teams/:id/signatures/:userId','whatsapp.manage',async(req,res)=>{ const template=String(req.body?.template||'').trim(); if(!template||template.length>500)throw httpError(400,'Assinatura inválida.'); res.json(await req.whatsapp.repository.upsertSignature({whatsappTeamId:uuid(req.params.id),userId:uuid(req.params.userId),enabled:req.body?.enabled!==false,template})); });

  route('get','/api/whatsapp/connections','whatsapp.read',async(req,res)=>res.json(await req.whatsapp.repository.listConnections()));
  route('post','/api/whatsapp/connections','whatsapp.manage',async(req,res)=>{ const kind=req.body?.kind; if(!['shared','personal'].includes(kind))throw httpError(400,'Tipo de conexão inválido.'); const ownerUserId=kind==='personal'?uuid(req.body?.ownerUserId||req.whatsapp.userId,'Proprietário'):null; res.status(201).json(await req.whatsapp.repository.createConnection({whatsappTeamId:uuid(req.body?.whatsappTeamId),kind,ownerUserId,displayName:String(req.body?.displayName||'').slice(0,120)})); });
  route('post','/api/whatsapp/connections/:id/connect','whatsapp.manage',async(req,res)=>{ const id=uuid(req.params.id); const result=sessions?await sessions.connect(id):await req.whatsapp.repository.requestConnectionAction(id,'connect'); res.status(202).json(result); });
  route('get','/api/whatsapp/connections/:id/status','whatsapp.read',async(req,res)=>{ const id=uuid(req.params.id); let result; if(sessions)result=await sessions.status(id); else if(statusClient)try{result=await statusClient.status(id);}catch{} res.json(result||await req.whatsapp.repository.connectionStatus(id)); });
  route('post','/api/whatsapp/connections/:id/disconnect','whatsapp.manage',async(req,res)=>{ const id=uuid(req.params.id); const payload={logout:!!req.body?.logout}; res.status(202).json(sessions?await sessions.disconnect(id,payload):await req.whatsapp.repository.requestConnectionAction(id,'disconnect',payload)); });
  route('delete','/api/whatsapp/connections/:id','whatsapp.manage',async(req,res)=>{ const id=uuid(req.params.id); if(sessions){await sessions.disconnect(id,{logout:true});await req.whatsapp.repository.deleteConnection(id);res.status(204).end();}else res.status(202).json(await req.whatsapp.repository.requestConnectionAction(id,'delete',{})); });

  route('get','/api/whatsapp/conversations','whatsapp.read',async(req,res)=>{ const l=limit(req,30); res.json(await req.whatsapp.repository.listConversations({limit:l,cursor:req.query.cursor||null,whatsappTeamId:req.query.whatsappTeamId,status:req.query.status,assignedUserId:req.query.assignedUserId})); });
  route('get','/api/whatsapp/conversations/:id/messages','whatsapp.read',async(req,res)=>res.json(await req.whatsapp.repository.listMessages(uuid(req.params.id),{limit:limit(req,50),cursor:req.query.cursor||null})));
  route('post','/api/whatsapp/conversations/:id/claim','whatsapp.assign',async(req,res)=>res.json(await req.whatsapp.repository.claim(uuid(req.params.id))));
  route('post','/api/whatsapp/conversations/:id/assign','whatsapp.assign',async(req,res)=>res.json(await req.whatsapp.repository.assign(uuid(req.params.id),uuid(req.body?.userId,'Usuário'))));
  route('post','/api/whatsapp/conversations/:id/release','whatsapp.assign',async(req,res)=>res.json(await req.whatsapp.repository.assign(uuid(req.params.id),null)));
  route('post','/api/whatsapp/conversations/:id/status','whatsapp.assign',async(req,res)=>{ if(!['open','waiting','resolved','archived'].includes(req.body?.status))throw httpError(400,'Status inválido.'); res.json(await req.whatsapp.repository.setStatus(uuid(req.params.id),req.body.status)); });
  route('post','/api/whatsapp/conversations/:id/read','whatsapp.read',async(req,res)=>res.json(await req.whatsapp.repository.markRead(uuid(req.params.id))));
  route('post','/api/whatsapp/conversations/:id/lead','whatsapp.read',async(req,res)=>res.json(await req.whatsapp.repository.linkLead(uuid(req.params.id),req.body?.leadId?uuid(req.body.leadId,'Lead'):null)));
  route('post','/api/whatsapp/conversations/:id/messages','whatsapp.send',async(req,res)=>{ const type=req.body?.type; const body=String(req.body?.body||''); const key=String(req.body?.idempotencyKey||'').trim(); if(!TYPES.has(type)||key.length<1||key.length>200||body.length>20000||(type==='text'&&!body.trim()))throw httpError(400,'Mensagem inválida.'); res.status(201).json(await req.whatsapp.repository.enqueue(uuid(req.params.id),{type,body,attachment:req.body?.attachment||null,idempotencyKey:key})); });
  route('post','/api/whatsapp/conversations/:id/media/upload','whatsapp.send',async(req,res)=>{ let meta;try{meta=validateUpload({type:req.body?.type,mimeType:req.body?.mimeType,size:Number(req.body?.size),fileName:req.body?.fileName});}catch(error){throw httpError(400,error.message);}res.status(201).json(await req.whatsapp.repository.prepareUpload(uuid(req.params.id),req.whatsapp.userId,meta)); });
  route('get','/api/whatsapp/attachments/:id/url','whatsapp.read',async(req,res)=>res.json(await req.whatsapp.repository.attachmentUrl(uuid(req.params.id,'Anexo'))));
  return { close: async () => {} };
}

module.exports = { installWhatsappRoutes };
