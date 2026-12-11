/* Demo offer source for the PorchRun driver prototype.
   No network calls. A real backend can replace createDemoOfferSource()
   as long as next() returns an offer with this shape:

   {
     id, storeName, storeAddress, dropoffArea,
     customerFirst, customerAddress, notes,
     basePay, tip, miles, minutes, bags,
     items: [{ id, name }]
   }

   Street addresses below are fictional and marked Demo.
   Town names are the Alma, Wisconsin area used for this prototype.
*/
(function (global) {
  var OFFERS = [
    {
      id: "alma-main",
      storeName: "Demo Dollar & General",
      storeAddress: "100 Demo Main St, Alma, WI 54610",
      dropoffArea: "Alma, WI",
      customerFirst: "Mara",
      customerAddress: "18 Demo River Rd, Alma, WI 54610",
      notes: "Porch faces the river. Leave the bags by the front door.",
      basePay: 7.25,
      tip: 3,
      miles: 2.4,
      minutes: 22,
      bags: 2,
      items: [
        { id: "paper", name: "Paper towels, 6 rolls" },
        { id: "milk", name: "Whole milk, 1 gallon" },
        { id: "bread", name: "Sandwich bread" },
        { id: "soap", name: "Dish soap" },
        { id: "bananas", name: "Bananas" }
      ]
    },
    {
      id: "cochrane-bluff",
      storeName: "Demo General Store",
      storeAddress: "20 Demo Bluff St, Cochrane, WI 54622",
      dropoffArea: "Cochrane, WI",
      customerFirst: "Earl",
      customerAddress: "7 Demo Coulee Ln, Cochrane, WI 54622",
      notes: "Gray house with a white porch rail. No need to knock.",
      basePay: 9.5,
      tip: 5,
      miles: 6.1,
      minutes: 34,
      bags: 3,
      items: [
        { id: "coffee", name: "Ground coffee" },
        { id: "eggs", name: "Eggs, dozen" },
        { id: "cereal", name: "Oat cereal" },
        { id: "batteries", name: "AA batteries, 8 pack" },
        { id: "trash", name: "Trash bags" },
        { id: "apples", name: "Apples, 3 lb bag" }
      ]
    },
    {
      id: "fountain-hill",
      storeName: "Demo Dollar & General",
      storeAddress: "50 Demo Hill St, Fountain City, WI 54629",
      dropoffArea: "Fountain City, WI",
      customerFirst: "Helen",
      customerAddress: "4 Demo Prairie St, Fountain City, WI 54629",
      notes: "Steep driveway. Call out when you arrive, then leave bags on the porch.",
      basePay: 8,
      tip: 2.5,
      miles: 4,
      minutes: 26,
      bags: 1,
      items: [
        { id: "soup", name: "Chicken soup, 4 cans" },
        { id: "crackers", name: "Saltine crackers" },
        { id: "tissue", name: "Tissues, 3 boxes" },
        { id: "tea", name: "Black tea" }
      ]
    },
    {
      id: "buffalo-lake",
      storeName: "Demo Market",
      storeAddress: "12 Demo Lake St, Buffalo City, WI 54622",
      dropoffArea: "Buffalo City, WI",
      customerFirst: "Dale",
      customerAddress: "33 Demo Shore Dr, Buffalo City, WI 54622",
      notes: "Side porch, not the lakeside door. Dog stays inside.",
      basePay: 11,
      tip: 6,
      miles: 8.8,
      minutes: 41,
      bags: 4,
      items: [
        { id: "water", name: "Bottled water, 24 pack" },
        { id: "chips", name: "Tortilla chips" },
        { id: "salsa", name: "Salsa" },
        { id: "cleaner", name: "All-purpose cleaner" },
        { id: "towels", name: "Bath tissue, 12 rolls" },
        { id: "frozen", name: "Frozen pizza" },
        { id: "juice", name: "Orange juice" }
      ]
    },
    {
      id: "nelson-prairie",
      storeName: "Demo General",
      storeAddress: "8 Demo Prairie Ave, Nelson, WI 54756",
      dropoffArea: "Nelson, WI",
      customerFirst: "June",
      customerAddress: "21 Demo County Rd, Nelson, WI 54756",
      notes: "Mailbox is at the road. The house is the blue one set back.",
      basePay: 6.75,
      tip: 4,
      miles: 3.1,
      minutes: 20,
      bags: 1,
      items: [
        { id: "flour", name: "All-purpose flour" },
        { id: "sugar", name: "Sugar, 4 lb" },
        { id: "butter", name: "Butter, 1 lb" },
        { id: "vanilla", name: "Vanilla extract" }
      ]
    },
    {
      id: "mondovi-broadway",
      storeName: "Demo Dollar & General",
      storeAddress: "240 Demo Broadway, Mondovi, WI 54755",
      dropoffArea: "Mondovi, WI",
      customerFirst: "Pete",
      customerAddress: "90 Demo Oak St, Mondovi, WI 54755",
      notes: "Leave bags inside the screen porch if it is unlatched.",
      basePay: 10.25,
      tip: 3.5,
      miles: 7.4,
      minutes: 36,
      bags: 2,
      items: [
        { id: "detergent", name: "Laundry detergent" },
        { id: "dryer", name: "Dryer sheets" },
        { id: "sponges", name: "Sponges" },
        { id: "foil", name: "Aluminum foil" },
        { id: "pasta", name: "Spaghetti" },
        { id: "sauce", name: "Pasta sauce" }
      ]
    },
    {
      id: "wabasha-pembroke",
      storeName: "Demo General Store",
      storeAddress: "15 Demo Pembroke Ave, Wabasha, MN 55981",
      dropoffArea: "Wabasha, MN",
      customerFirst: "Ruth",
      customerAddress: "6 Demo Beach St, Wabasha, MN 55981",
      notes: "Use the side door. The front steps are uneven.",
      basePay: 12,
      tip: 7,
      miles: 9.6,
      minutes: 44,
      bags: 3,
      items: [
        { id: "cat", name: "Cat food, 4 cans" },
        { id: "litter", name: "Cat litter" },
        { id: "yogurt", name: "Yogurt, 4 pack" },
        { id: "granola", name: "Granola bars" },
        { id: "wipes", name: "Disinfecting wipes" }
      ]
    },
    {
      id: "alma-north",
      storeName: "Demo Hometown Market",
      storeAddress: "410 Demo North St, Alma, WI 54610",
      dropoffArea: "North Alma, WI",
      customerFirst: "Luis",
      customerAddress: "55 Demo Second St, Alma, WI 54610",
      notes: "Porch light will be on. Two bags. Do not leave them in the sun.",
      basePay: 8.75,
      tip: 4.5,
      miles: 3.6,
      minutes: 24,
      bags: 2,
      items: [
        { id: "rice", name: "White rice, 2 lb" },
        { id: "beans", name: "Black beans, 3 cans" },
        { id: "tortillas", name: "Flour tortillas" },
        { id: "cheese", name: "Shredded cheese" },
        { id: "oil", name: "Vegetable oil" },
        { id: "onion", name: "Yellow onions, 2" }
      ]
    }
  ];

  function createDemoOfferSource(startIndex) {
    var cursor = startIndex || 0;
    return {
      next: function () {
        var offer = OFFERS[cursor % OFFERS.length];
        cursor = (cursor + 1) % OFFERS.length;
        return JSON.parse(JSON.stringify(offer));
      },
      index: function () {
        return cursor;
      }
    };
  }

  global.PorchRunDriverData = {
    offers: OFFERS,
    createDemoOfferSource: createDemoOfferSource
  };
})(window);
