const fs=require('fs');const path=require('path');const {execFileSync}=require('child_process');
const root=path.join(__dirname,'..');
const requiredFiles=['server.js','package.json','render.yaml','postgresql.sql','public/index.html','public/home.html','public/app.js','public/styles.css','public/icons/icon-512.png'];
const missing=requiredFiles.filter(f=>!fs.existsSync(path.join(root,f)));
if(missing.length){console.error('Missing required files:',missing.join(', '));process.exit(1)}
for(const f of ['server.js','public/app.js']){execFileSync(process.execPath,['--check',path.join(root,f)],{stdio:'inherit'})}
const pub=fs.readdirSync(path.join(root,'public')).filter(f=>f.endsWith('.html'));
const requiredPages=['index.html','home.html','services.html','businesses.html','professionals.html','service.html','business.html','professional.html','login.html','signup.html','dashboard.html','contact.html','faq.html','terms.html','privacy.html','refund.html','cookies.html','security-center.html','404.html'];
const pageMissing=requiredPages.filter(f=>!pub.includes(f));
if(pageMissing.length){console.error('Missing public pages:',pageMissing.join(', '));process.exit(1)}
const app=fs.readFileSync(path.join(root,'public/app.js'),'utf8');
for(const fake of ['Tunde Ade','Blessing Clean','Amaka Events','Kenny Tech']) if(app.includes(fake)) throw new Error(`Fake provider remains in frontend: ${fake}`);
for(const previewText of ['Preview sample only','Deploy the Node/PostgreSQL backend','Spark Editor has no PostgreSQL API','preview-michael-oluwasemire5']) if(app.includes(previewText)) throw new Error(`Development preview content remains in public app: ${previewText}`);
if(!app.includes('const API="/api"')) throw new Error('Frontend API base must be root-relative');
for(const file of fs.readdirSync(path.join(root,'public')).filter(f=>f.endsWith('.html'))){
 const html=fs.readFileSync(path.join(root,'public',file),'utf8');
 const refs=[...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(m=>m[1]);
 for(const ref of refs){
  if(!ref || /^(?:https?:|mailto:|tel:|data:|javascript:|#|\/api\/)/i.test(ref)) continue;
  const clean=ref.split('#')[0].split('?')[0];
  if(!clean || clean.startsWith('/')) continue;
  const target=path.join(root,'public',clean);
  if(!fs.existsSync(target) && !clean.endsWith('/')) throw new Error(`Broken relative asset/link in public/${file}: ${ref}`);
 }
}
const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
if(!server.includes('app.get(["/home", "/home/", "/index.html", "/home/index.html"]')) throw new Error('Clean /home route missing');
if(!server.includes('app.get("/api/categories"')) throw new Error('Dynamic category endpoint missing');
if(!server.includes('app.get("/api/states"')) throw new Error('State endpoint missing');
if(!server.includes("u.role='worker'")) throw new Error('Worker-only category filtering missing');
if(!server.includes('app.get("*", (req, res) => res.status(404)')) throw new Error('Real 404 catch-all missing');
if(server.includes('SELECT id, updated_at FROM listings')) throw new Error('Sitemap references missing listings.updated_at column');
const login=fs.readFileSync(path.join(root,'public','login.html'),'utf8').toLowerCase();
if(!login.includes('continue with google')) throw new Error('Google login UI is missing');
if(!server.includes('/api/auth/google/config') || !server.includes('oauth2.googleapis.com/tokeninfo')) throw new Error('Google authentication backend verification is missing');
if(!server.includes("!['customer','worker'].includes(req.user.account_role)")) throw new Error('Listing ownership guard must validate the authenticated account role.');
const states=['Lagos','Federal Capital Territory','Rivers','Oyo','Kano','Kaduna','Enugu','Delta','Edo','Ogun','Anambra','Akwa Ibom','Cross River','Kwara','Plateau','Imo','Abia','Benue','Niger','Osun','Ondo','Katsina'];
for(const st of states) if(!server.includes(`"${st}"`)) throw new Error(`State missing: ${st}`);
console.log(`Production static checks passed: ${pub.length} HTML pages, ${states.length} popular states, dynamic worker categories, logo and JS syntax.`);
if(process.env.NODE_ENV==='production'){
 const env=['DATABASE_URL','JWT_SECRET','ADMIN_EMAIL','ADMIN_PASSWORD','BREVO_API_KEY','BREVO_FROM_EMAIL','SITE_URL','CONTACT_TO_EMAIL','GOOGLE_CLIENT_ID'];
 const miss=env.filter(k=>!process.env[k]);
 if(miss.length){console.error('Missing production env:',miss.join(', '));process.exit(2)}
 console.log('Production environment variables are present.');
}
