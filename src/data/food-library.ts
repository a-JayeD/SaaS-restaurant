// Built-in food library: common restaurant food in Bangladesh with a photo and a short description. An owner taps one,
// types a price, and it becomes a normal menu item they can edit. Photos: public/food/<slug>-960.webp and -320.webp,
// credits in public/photo-credits.html (a unit test keeps the list, the files and the credits in step).
export type LibraryCategory = { key: string; bn: string; en: string };
export type LibraryFood = { slug: string; category: string; bn: string; en: string; about_bn: string; about_en: string };

export const LIBRARY_CATEGORIES: LibraryCategory[] = [
  { key: 'rice', bn: 'ভাত ও বিরিয়ানি', en: 'Rice & Biryani' },
  { key: 'curry', bn: 'তরকারি', en: 'Curries' },
  { key: 'kebab', bn: 'কাবাব ও রুটি', en: 'Kebab & Bread' },
  { key: 'fast', bn: 'ফাস্ট ফুড', en: 'Fast Food' },
  { key: 'chinese', bn: 'চাইনিজ ও থাই', en: 'Chinese & Thai' },
  { key: 'snack', bn: 'নাস্তা', en: 'Snacks' },
  { key: 'dessert', bn: 'মিষ্টি ও ডেজার্ট', en: 'Desserts' },
  { key: 'drink', bn: 'পানীয়', en: 'Drinks' },
];

// slug | category | Bangla name | English name | Bangla description | English description
const ROWS = `
kacchi-biryani|rice|কাচ্চি বিরিয়ানি|Kacchi Biryani|সুগন্ধি চাল, নরম খাসির মাংস আর আলু দিয়ে দমে রান্না|Fragrant rice slow-cooked with tender mutton and potato
chicken-biryani|rice|চিকেন বিরিয়ানি|Chicken Biryani|মসলায় মাখানো মুরগি আর বাসমতি চালের বিরিয়ানি|Spiced chicken layered with basmati rice
beef-tehari|rice|গরুর তেহারি|Beef Tehari|সরিষার তেলে রান্না ছোট টুকরো গরুর মাংসের তেহারি|Small pieces of beef and rice cooked in mustard oil
morog-polao|rice|মোরগ পোলাও|Morog Polao|ঘি দেওয়া পোলাওয়ের সাথে নরম মুরগির মাংস|Ghee rice served with tender chicken
bhuna-khichuri|rice|ভুনা খিচুড়ি|Bhuna Khichuri|ভাজা মুগ ডাল আর চালের ঝরঝরে খিচুড়ি|Roasted lentils and rice cooked with spices
polao|rice|সাদা পোলাও|Polao|ঘি আর বেরেস্তা দেওয়া সুগন্ধি পোলাও|Fragrant rice with ghee and fried onion
plain-rice|rice|সাদা ভাত|Steamed Rice|গরম গরম ঝরঝরে সাদা ভাত|Hot, fluffy plain rice
fried-rice|rice|চিকেন ফ্রাইড রাইস|Chicken Fried Rice|ডিম, সবজি আর মুরগি দিয়ে ভাজা ভাত|Wok-fried rice with egg, vegetables and chicken
chicken-roast|curry|চিকেন রোস্ট|Chicken Roast|বিয়েবাড়ির স্বাদে ঘন মিষ্টি-ঝাল গ্রেভির রোস্ট|Wedding-style chicken in a rich, mildly sweet gravy
chicken-curry|curry|মুরগির ঝোল|Chicken Curry|ঘরোয়া মসলায় রান্না মুরগির মাংস|Home-style chicken cooked in spiced gravy
butter-chicken|curry|বাটার চিকেন|Butter Chicken|টমেটো, মাখন আর ক্রিমের গ্রেভিতে মুরগি|Chicken in a creamy tomato and butter sauce
beef-bhuna|curry|গরুর মাংস ভুনা|Beef Bhuna|কষানো মসলায় ঘন করে রান্না গরুর মাংস|Beef slow-cooked until the spices turn thick and dark
mutton-curry|curry|খাসির মাংস|Mutton Curry|নরম খাসির মাংস, ঘন মসলার ঝোলে|Tender mutton in a thick spiced gravy
nihari|curry|নেহারি|Nihari|সারারাত জ্বাল দেওয়া গরুর নলির ঝোল|Beef shank stew simmered for hours
fish-curry|curry|মাছের ঝোল|Fish Curry|তাজা মাছ, পেঁয়াজ-মরিচের হালকা ঝোলে|Fresh fish in a light onion and chilli curry
ilish|curry|ইলিশ মাছ|Hilsa Fish|পদ্মার ইলিশ, দেশি মসলার স্বাদে|Hilsa, the national fish, with local spices
fried-fish|curry|মাছ ভাজা|Fried Fish|হলুদ-মরিচ মাখিয়ে মচমচে করে ভাজা মাছ|Fish rubbed with turmeric and chilli, fried crisp
prawn-malai-curry|curry|চিংড়ি মালাইকারি|Prawn Malai Curry|নারকেল দুধে রান্না বড় চিংড়ি|Large prawns cooked in coconut milk
egg-curry|curry|ডিম ভুনা|Egg Curry|ভাজা সেদ্ধ ডিম, পেঁয়াজ-মসলার ঝোলে|Boiled eggs in an onion and spice gravy
mixed-vegetables|curry|মিক্সড সবজি|Mixed Vegetables|মৌসুমি সবজি হালকা মসলায় রান্না|Seasonal vegetables cooked with light spices
dal|curry|ঘন ডাল|Dal|রসুন-পেঁয়াজের ফোড়ন দেওয়া ডাল|Lentils finished with fried garlic and onion
bhorta|curry|ভর্তা|Bhorta|সরিষার তেল, মরিচ আর পেঁয়াজে মাখানো ভর্তা|Mashed with mustard oil, chilli and onion
salad|curry|সালাদ|Salad|শসা, টমেটো, পেঁয়াজ আর লেবুর তাজা সালাদ|Fresh cucumber, tomato, onion and lemon
sheekh-kebab|kebab|শিক কাবাব|Sheekh Kebab|মসলা মাখানো মাংস কয়লার আগুনে পোড়ানো|Spiced meat grilled on skewers over charcoal
grilled-chicken|kebab|গ্রিল চিকেন|Grilled Chicken|মসলায় মাখিয়ে আগুনে ঝলসানো মুরগি|Marinated chicken roasted over fire
tandoori-chicken|kebab|তন্দুরি চিকেন|Tandoori Chicken|দই-মসলায় মাখানো মুরগি তন্দুরে সেঁকা|Yoghurt-marinated chicken baked in a tandoor
chicken-tikka|kebab|চিকেন টিক্কা|Chicken Tikka|হাড় ছাড়া মুরগির টুকরো কয়লায় পোড়ানো|Boneless chicken pieces grilled over charcoal
shami-kebab|kebab|শামি কাবাব|Shami Kebab|মাংস আর ডালের নরম ভাজা কাবাব|Soft fried patties of minced meat and lentils
naan|kebab|নান রুটি|Naan|তন্দুরে সেঁকা নরম গরম নান|Soft bread fresh from the tandoor
paratha|kebab|পরোটা|Paratha|ভাঁজে ভাঁজে মচমচে গরম পরোটা|Flaky, layered flatbread
luchi|kebab|লুচি|Luchi|ফোলা ফোলা গরম লুচি|Light, puffed fried bread
kathi-roll|kebab|চিকেন রোল|Chicken Roll|পরোটায় মোড়ানো মুরগি, পেঁয়াজ আর সস|Chicken, onion and sauce wrapped in paratha
mughlai-paratha|kebab|মোগলাই পরোটা|Mughlai Paratha|ডিম আর কিমার পুর ভরা ভাজা পরোটা|Fried paratha stuffed with egg and minced meat
chicken-burger|fast|চিকেন বার্গার|Chicken Burger|মচমচে চিকেন, লেটুস আর সস|Crispy chicken with lettuce and sauce
beef-burger|fast|বিফ চিজ বার্গার|Beef Cheese Burger|রসালো বিফ প্যাটি, গলানো চিজ|Juicy beef patty with melted cheese
fried-chicken|fast|ফ্রাইড চিকেন|Fried Chicken|বাইরে মচমচে, ভেতরে রসালো|Crispy outside, juicy inside
french-fries|fast|ফ্রেঞ্চ ফ্রাই|French Fries|সোনালি করে ভাজা মচমচে আলু|Golden, crispy potato fries
pizza|fast|পিৎজা|Pizza|চিজ আর টপিং দেওয়া গরম পিৎজা|Hot pizza with cheese and toppings
chicken-sandwich|fast|চিকেন স্যান্ডউইচ|Chicken Sandwich|মুরগির পুর ভরা গ্রিল করা মচমচে স্যান্ডউইচ|Crisp grilled sandwich with a chicken filling
shawarma|fast|শর্মা|Shawarma|মাংস, সালাদ আর গার্লিক সসের রোল|Sliced meat, salad and garlic sauce in a wrap
pasta|fast|ক্রিমি পাস্তা|Creamy Pasta|চিজ আর ক্রিম সসে মাখানো পাস্তা|Pasta tossed in a cheese and cream sauce
chicken-wings|fast|চিকেন উইংস|Chicken Wings|ঝাল সসে মাখানো মচমচে উইংস|Crispy wings tossed in spicy sauce
nuggets|fast|চিকেন নাগেটস|Chicken Nuggets|ছোটদের প্রিয় মচমচে নাগেটস|Crispy bite-size chicken pieces
steak|fast|বিফ স্টেক|Beef Steak|গ্রিল করা রসালো গরুর মাংসের স্টেক|Juicy beef steak from the grill
chow-mein|chinese|চাওমিন|Chow Mein|সবজি দিয়ে কড়া আঁচে ভাজা নুডলস|Noodles stir-fried with vegetables
momo|chinese|মোমো|Momo|ভাপে সেদ্ধ মোমো, ঝাল চাটনির সাথে|Steamed dumplings with spicy dip
thai-soup|chinese|থাই স্যুপ|Thai Soup|মাশরুম আর টমেটোর টক-ঝাল স্যুপ|Hot and sour soup with mushroom and tomato
corn-soup|chinese|কর্ন স্যুপ|Corn Soup|ভুট্টা দিয়ে ঘন নরম স্বাদের স্যুপ|Thick, mild sweetcorn soup
spring-roll|chinese|স্প্রিং রোল|Spring Roll|সবজির পুর ভরা মচমচে রোল|Crispy rolls filled with vegetables
fuchka|snack|ফুচকা|Fuchka|মচমচে ফুচকা, মসলা আলু আর টক পানি|Crispy shells with spiced potato and tamarind water
chotpoti|snack|চটপটি|Chotpoti|ডাবলি, আলু, ডিম আর তেঁতুলের টক|Chickpeas, potato, egg and tamarind
singara|snack|সিঙ্গারা|Singara|মসলা আলুর পুর ভরা মচমচে সিঙ্গারা|Crispy pastry filled with spiced potato
samosa|snack|সমুচা|Samosa|পুর ভরা তিনকোনা মচমচে সমুচা|Crisp triangles with a savoury filling
haleem|snack|হালিম|Haleem|ডাল, গম আর মাংসের ঘন হালিম|Thick stew of lentils, wheat and meat
jhalmuri|snack|ঝালমুড়ি|Jhalmuri|মুড়ি, চানাচুর, মরিচ আর সরিষার তেল|Puffed rice with chilli, peanuts and mustard oil
piyaju|snack|পেঁয়াজু|Piyaju|ডাল আর পেঁয়াজের মচমচে বড়া|Crispy lentil and onion fritters
roshogolla|dessert|রসগোল্লা|Roshogolla|ছানার নরম মিষ্টি, চিনির সিরায়|Soft milk-curd balls in syrup
gulab-jamun|dessert|গোলাপজাম|Gulab Jamun|সিরায় ভেজানো গরম কালচে মিষ্টি|Warm fried milk sweets soaked in syrup
jilapi|dessert|জিলাপি|Jilapi|গরম মচমচে রসালো জিলাপি|Hot, crisp and syrupy spirals
mishti-doi|dessert|মিষ্টি দই|Mishti Doi|মাটির পাত্রে জমানো মিষ্টি দই|Sweet yoghurt set in a clay pot
firni|dessert|ফিরনি|Firni|দুধ আর চালের গুঁড়ার ঠান্ডা ডেজার্ট|Chilled milk and ground-rice pudding
pudding|dessert|ক্যারামেল পুডিং|Caramel Pudding|ডিম-দুধের নরম পুডিং, ক্যারামেলসহ|Silky egg custard with caramel
ice-cream|dessert|আইসক্রিম|Ice Cream|ঠান্ডা ঠান্ডা ক্রিমি আইসক্রিম|Cold, creamy ice cream
chocolate-cake|dessert|চকলেট কেক|Chocolate Cake|নরম চকলেট কেকের স্লাইস|Soft, rich slice of chocolate cake
waffle|dessert|ওয়াফেল|Waffle|মচমচে ওয়াফেল, মিষ্টি টপিংসহ|Crisp waffle with sweet topping
faluda|dessert|ফালুদা|Faluda|দুধ, নুডলস, জেলি আর আইসক্রিম|Milk, noodles, jelly and ice cream
borhani|drink|বোরহানি|Borhani|দই, পুদিনা আর মসলার টক পানীয়|Spiced yoghurt drink with mint
lassi|drink|লাচ্ছি|Lassi|ঠান্ডা মিষ্টি দইয়ের লাচ্ছি|Cold, sweet yoghurt drink
milk-tea|drink|দুধ চা|Milk Tea|ঘন দুধের কড়া চা|Strong tea with milk
lemon-tea|drink|লেবু চা|Lemon Tea|লেবু দেওয়া রং চা|Black tea with lemon
coffee|drink|কফি|Coffee|গরম ফেনা ওঠা কফি|Hot coffee with milk foam
cold-coffee|drink|কোল্ড কফি|Cold Coffee|বরফ দেওয়া ঠান্ডা কফি|Iced coffee with milk
milkshake|drink|মিল্কশেক|Milkshake|ঘন ঠান্ডা মিল্কশেক|Thick, cold milkshake
lemonade|drink|লেবুর শরবত|Lemonade|তাজা লেবুর ঠান্ডা শরবত|Fresh, cold lemon drink
mango-juice|drink|আমের জুস|Mango Juice|পাকা আমের ঠান্ডা জুস|Cold juice of ripe mangoes
orange-juice|drink|কমলার জুস|Orange Juice|তাজা কমলার জুস|Fresh orange juice
soft-drink|drink|কোমল পানীয়|Soft Drink|বরফ ঠান্ডা কোমল পানীয়|Ice-cold fizzy drink
water|drink|পানি|Mineral Water|বোতলজাত বিশুদ্ধ পানি|Bottled drinking water
`;

export const FOOD_LIBRARY: LibraryFood[] = ROWS.trim().split('\n').map((row) => {
  const [slug, category, bn, en, about_bn, about_en] = row.split('|');
  return { slug, category, bn, en, about_bn, about_en };
});
