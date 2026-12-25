/* The shops, banks and services whose website Money knows, so a logo can be looked up without sending what a payee is called
   anywhere (core/logo.ts). A name alone stands for its letters + ".com"; the others give their website after "=". Names are
   written the way brandKey() writes them: lower case, no accents or apostrophes, "and" for "&", one space between words. One that
   is also a first name or an everyday word ends with "!" and counts only as the whole name, so "Ross Stores" gets its logo and
   a person called Ross doesn't. */
const LIST = `walmart,wal mart=walmart.com,wm supercenter=walmart.com,target,costco,sams club,bjs,kroger,publix,safeway,albertsons,aldi,lidl,wegmans,meijer,trader joes,\
whole foods=wholefoodsmarket.com,wholefds=wholefoodsmarket.com,heb,h e b=heb.com,sprouts,winn dixie,food lion,giant eagle,stop and shop,shoprite,hy vee=hy-vee.com,piggly wiggly,\
harris teeter,ralphs,fred meyer,king soopers,winco foods,h mart,99 ranch,patel brothers=patelbros.com,instacart,dollar tree,dollar general,family dollar,five below,big lots,cvs,\
walgreens,rite aid,boots!,superdrug,rossmann=rossmann.de,dm drogerie=dm.de,shoppers drug mart=shoppersdrugmart.ca,home depot,lowes,ace hardware,menards,harbor freight,ikea,\
wayfair,bed bath and beyond,homegoods,home goods=homegoods.com,crate and barrel,west elm,pottery barn,williams sonoma=williams-sonoma.com,container store,michaels!,joann,\
hobby lobby,tractor supply,sherwin williams=sherwin-williams.com,best buy,bestbuy,apple!,microsoft,xbox,playstation,sony,nintendo,steam!=steampowered.com,\
steamgames=steampowered.com,samsung,dell,hp,lenovo,newegg,micro center,gamestop,b and h photo=bhphotovideo.com,amazon,amzn=amazon.com,prime video,kindle unlimited=amazon.com,\
amazon web services=aws.amazon.com,aws=aws.amazon.com,ebay,etsy,temu,shein,aliexpress,alibaba,shopify,chewy,zappos,asos,zalando,otto!=otto.de,flipkart,myntra,mercado libre,gap!,\
old navy,banana republic,h and m=hm.com,zara,uniqlo,nike,adidas,puma!,under armour,lululemon,levis=levi.com,macys,nordstrom,nordstrom rack,kohls,jcpenney,tj maxx,marshalls,\
ross!=rossstores.com,burlington,sephora,ulta,bath and body works,victorias secret,foot locker,dsw,rei,patagonia!,north face=thenorthface.com,dicks sporting goods,\
academy sports=academy.com,bass pro shops=basspro.com,cabelas,carhartt,skechers,crocs,vans!,primark,marks and spencer,m and s=marksandspencer.com,john lewis,c and a=c-and-a.com,\
decathlon,warby parker,lenscrafters,1 800 contacts=1800contacts.com,mcdonalds,mcdonald=mcdonalds.com,starbucks,dunkin=dunkindonuts.com,chipotle,taco bell,burger king=bk.com,\
wendys,subway,chick fil a=chick-fil-a.com,kfc,popeyes,panera=panerabread.com,dominos,pizza hut,papa johns,little caesars,five guys,shake shack,in n out=in-n-out.com,\
sonic drive in,arbys,dairy queen,panda express,olive garden,applebees,chilis,outback steakhouse=outback.com,texas roadhouse,red lobster,\
cheesecake factory=thecheesecakefactory.com,cracker barrel,ihop,dennys,waffle house,buffalo wild wings,wingstop,jimmy johns,jersey mikes,firehouse subs,qdoba,sweetgreen,cava!,\
krispy kreme,baskin robbins,tim hortons,costa coffee=costa.co.uk,pret=pret.com,greggs=greggs.co.uk,nandos=nandos.co.uk,peets=peets.com,dutch bros,raising canes,culvers,\
whataburger,zaxbys,white castle,jack in the box,carls jr,hardees,el pollo loco,del taco,pf changs,red robin,dave and busters,doordash,uber eats,ubereats,uber,lyft,grubhub,\
postmates,deliveroo=deliveroo.co.uk,just eat=just-eat.co.uk,lieferando=lieferando.de,swiggy,zomato,gopuff,hellofresh,blue apron,bolt!=bolt.eu,gojek,shell,exxon,\
exxonmobil=exxon.com,mobil,chevron,bp,texaco,circle k,7 eleven=7-eleven.com,wawa,sheetz,quiktrip,racetrac,speedway,sunoco,valero,phillips 66,conoco,citgo,arco,loves!=loves.com,\
pilot flying j,caseys!,kwik trip,cumberland farms,buc ees=buc-ees.com,aral=aral.de,esso,totalenergies,repsol,petro canada=petro-canada.ca,tesla,chargepoint,electrify america,\
evgo,autozone,oreilly auto=oreillyauto.com,advance auto parts,napa auto parts=napaonline.com,jiffy lube,valvoline,discount tire,goodyear,pep boys,carvana,carmax,toyota,honda,\
ford!,hyundai,nissan,bmw,mercedes benz=mercedes-benz.com,volkswagen=vw.com,netflix,spotify,hulu,disney plus,disney=disney.com,hbo max,paramount plus,peacock=peacocktv.com,\
youtube,google youtube=youtube.com,audible,pandora!,siriusxm,sirius xm,tidal!,deezer,crunchyroll,twitch=twitch.tv,patreon,substack,espn,dazn,sling tv=sling.com,roku,now tv,\
hotstar,google,adobe,dropbox,icloud,openai,chatgpt,github,gitlab,notion!=notion.so,figma,canva,slack!,zoom!=zoom.us,linkedin,grammarly,1password,lastpass,bitwarden,dashlane,\
nordvpn,expressvpn,proton!=proton.me,digitalocean,cloudflare,namecheap,godaddy,squarespace,wix,wordpress,mailchimp,evernote,todoist,duolingo,coursera,udemy,skillshare,quizlet,\
chegg,quickbooks=intuit.com,turbotax=intuit.com,intuit,h and r block=hrblock.com,docusign,norton!,mcafee,backblaze,new york times=nytimes.com,nytimes,ny times=nytimes.com,\
washington post,wall street journal=wsj.com,wsj,economist,financial times=ft.com,bloomberg,chase,jpmorgan chase=chase.com,jp morgan chase=chase.com,bank of america,\
bofa=bankofamerica.com,wells fargo,citi,citibank=citi.com,capital one,american express,amex=americanexpress.com,discover,us bank,u s bank=usbank.com,pnc,td bank=td.com,truist,\
fifth third=53.com,regions bank=regions.com,citizens bank,huntington bank=huntington.com,keybank=key.com,m and t bank=mtb.com,ally,goldman sachs,synchrony,barclays,\
barclaycard=barclaycard.co.uk,navy federal=navyfederal.org,usaa,penfed=penfed.org,schwab,charles schwab=schwab.com,fidelity,vanguard,robinhood,etrade,e trade=etrade.com,\
merrill lynch=ml.com,merrill edge,betterment,wealthfront,acorns!,coinbase,kraken!,binance,sofi,chime!,venmo,paypal,cash app=cash.app,zelle=zellepay.com,wise!,\
transferwise=wise.com,revolut,monzo,starling bank,n26,klarna,affirm!,afterpay,western union,moneygram,remitly,xoom,hsbc,lloyds bank,natwest,santander,\
deutsche bank=deutsche-bank.de,commerzbank=commerzbank.de,sparkasse=sparkasse.de,ing diba=ing.de,dkb=dkb.de,bnp paribas,bbva,caixabank=caixabank.es,rbc,scotiabank,\
td canada trust=td.com,bmo,cibc,commonwealth bank=commbank.com.au,westpac=westpac.com.au,anz,hdfc=hdfcbank.com,icici=icicibank.com,axis bank,state bank of india=sbi.co.in,\
sbi=sbi.co.in,kotak,emirates nbd,verizon,at and t=att.com,att,t mobile=t-mobile.com,tmobile=t-mobile.com,comcast=xfinity.com,xfinity,spectrum!,cox communications=cox.com,\
centurylink,google fi=google.com,mint mobile,cricket wireless,boost mobile,vodafone,telekom=telekom.de,deutsche telekom=telekom.de,movistar=movistar.es,virgin media,telus,\
telstra=telstra.com.au,airtel=airtel.in,jio,duke energy=duke-energy.com,pg and e=pge.com,con edison=coned.com,coned,dominion energy,national grid,\
southern california edison=sce.com,florida power and light=fpl.com,fpl,xcel energy,dte energy,comed,georgia power,waste management=wm.com,republic services,\
octopus energy=octopus.energy,british gas=britishgas.co.uk,edf=edf.fr,eon!,geico,progressive!,state farm,allstate,liberty mutual,farmers insurance=farmers.com,travelers!,\
nationwide!,aetna,cigna,humana,unitedhealthcare=uhc.com,united healthcare=uhc.com,blue cross blue shield=bcbs.com,kaiser permanente=kaiserpermanente.org,metlife,prudential,\
new york life,aflac,delta dental,axa,allianz,aviva,delta air lines=delta.com,delta airlines=delta.com,united airlines=united.com,american airlines=aa.com,\
southwest airlines=southwest.com,jetblue,alaska airlines=alaskaair.com,spirit airlines=spirit.com,frontier airlines=flyfrontier.com,british airways,lufthansa,air france,klm,\
emirates,qatar airways,etihad,air india,indigo airlines=goindigo.in,ryanair,easyjet,air canada,qantas,airbnb,vrbo,booking com=booking.com,expedia,hotels com=hotels.com,priceline,\
kayak!,tripadvisor,marriott,hilton,hyatt,ihg,holiday inn=ihg.com,best western,wyndham=wyndhamhotels.com,hampton inn=hilton.com,motel 6,hertz,enterprise rent a car=enterprise.com,\
avis,budget rent a car=budget.com,turo,zipcar,amtrak,greyhound,trainline=thetrainline.com,deutsche bahn=bahn.de,renfe,tfl=tfl.gov.uk,transport for london=tfl.gov.uk,\
irctc=irctc.co.in,makemytrip,planet fitness,la fitness,equinox!,orangetheory,crunch fitness=crunch.com,anytime fitness,golds gym,24 hour fitness,ymca=ymca.org,\
peloton=onepeloton.com,strava,fitbit,myfitnesspal,headspace,weight watchers,noom,usps,ups,ups store=theupsstore.com,fedex,dhl,royal mail,deutsche post=deutschepost.de,\
stamps com=stamps.com,petco,petsmart,barnes and noble,staples,office depot,officemax=officedepot.com,lego,amc theatres,regal cinemas=regmovies.com,cinemark,ticketmaster,stubhub,\
seatgeek,eventbrite,live nation,fandango,topgolf,six flags,roblox,epic games,riot games,blizzard,tesco,sainsburys=sainsburys.co.uk,asda,morrisons,waitrose,ocado,rewe=rewe.de,\
edeka=edeka.de,kaufland=kaufland.de,carrefour,auchan=auchan.fr,mercadona=mercadona.es,el corte ingles=elcorteingles.es,mediamarkt=mediamarkt.de,media markt=mediamarkt.de,fnac,\
obi!=obi.de,hornbach=hornbach.de,albert heijn=ah.nl,migros=migros.ch,argos!=argos.co.uk,currys=currys.co.uk,screwfix,waterstones,loblaws=loblaws.ca,canadian tire=canadiantire.ca,\
sobeys,dollarama,woolworths=woolworths.com.au,coles!=coles.com.au,bunnings=bunnings.com.au,kmart,officeworks=officeworks.com.au,jb hi fi=jbhifi.com.au,bigbasket,blinkit,paytm,\
phonepe,dmart=dmart.in,croma,alipay,taobao,tmall,meituan,goodwill=goodwill.org,public storage,extra space storage=extraspace.com,u haul=uhaul.com,uhaul,adt,simplisafe,zillow,\
great clips,supercuts,sport clips,massage envy,labcorp,quest diagnostics,goodrx,dollar shave club,apple com=apple.com,apple store=apple.com,apple cash=apple.com,\
apple card=apple.com,apple pay=apple.com,apple music=apple.com,apple services=apple.com,ross stores,ross dress for less=rossstores.com,gap outlet=gap.com,gap factory=gap.com,\
steam games=steampowered.com,steam purchase=steampowered.com,zoom us=zoom.us,zoom video=zoom.us,michaels stores=michaels.com,loves travel=loves.com,loves country=loves.com,\
caseys general=caseys.com,caseys gen=caseys.com,progressive insurance=progressive.com,progressive ins=progressive.com,travelers insurance=travelers.com,\
nationwide insurance=nationwide.com,spectrum mobile=spectrum.com,spectrum internet=spectrum.com,bolt eu=bolt.eu,ford credit=ford.com,ford motor=ford.com,chime bank=chime.com,\
wise payments=wise.com,notion labs=notion.so,slack technologies=slack.com,norton antivirus=norton.com,affirm inc=affirm.com`;

export const brandKey = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the /, '');
let sites: Map<string, string> | undefined, longest = 1;
export function brands() {
  return sites ??= new Map(LIST.split(',').map(b => {
    const [name, site] = b.split('=');
    longest = Math.max(longest, name.split(' ').length);
    return [name, site || name.replace(/[ !]/g, '') + '.com'];
  }));
}
// The website of the brand a name begins with ("WALMART #1234", "Chase Freedom Unlimited"), or '' when Money knows none
export function brandSite(name: string): string {
  const all = brands(), words = brandKey(name).split(' ');
  for (let n = Math.min(longest, words.length); n > 0; n--) { const site = all.get(words.slice(0, n).join(' ')); if (site) return site; }
  return all.get(words.filter(w => !/\d/.test(w)).join(' ') + '!') || '';
}
