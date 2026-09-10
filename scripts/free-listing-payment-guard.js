const fs=require('fs');
const path=require('path');
const root=path.join(__dirname,'..');
const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
const client=fs.readFileSync(path.join(root,'list-business.js'),'utf8');
const html=fs.readFileSync(path.join(root,'list-business.html'),'utf8');
const failures=[];
if(!server.includes('app.post("/api/listing/free-launch", jwtUser, paymentLimiter, submitFreeLaunchListing)')) failures.push('Free listing endpoint missing.');
if(!server.includes('payment_status,referral_code_used,referral_code_owner,status,listing_expires_at)')) failures.push('Free listing insert shape missing.');
if(!server.includes("VALUES($1,$2,$3,$4,$5,$6,$7,0,'free_launch'")) failures.push('Free launch listing does not force payment amount to zero/free_launch status.');
if(!server.includes('if (!isLaunchPromoActive())')) failures.push('Promo date guard missing.');
if(!server.includes('PAYSTACK_SECRET_KEY')) failures.push('Paystack integration marker missing (expected for separate booking payments).');
if(!server.includes('Listing payment boundary')) failures.push('Explicit listing/payment boundary guard missing.');
if(!client.includes('api("listing/free-launch"')) failures.push('Listing page does not use the free-launch endpoint.');
if(/payListingButton/.test(client)||/payListingButton/.test(html)) failures.push('Listing page still uses a payment-oriented submit control id.');
if(/transaction\/initialize/.test(client)) failures.push('Listing page client code directly initializes Paystack.');
if(/Paystack|paystack/i.test(client)) failures.push('Listing page client code references Paystack.');
if(failures.length){console.error(failures.join('\n'));process.exit(1)}
console.log('Free-listing payment guard passed: no Paystack initialization path exists in the listing flow.');
