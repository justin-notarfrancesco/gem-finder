"""Which venues count for Indie towns, and as what kind."""

import re

from cafes import plain


def either(*parts):
    return re.compile("|".join(parts))


def words(name):
    return " ".join(plain(name).split())


# Matched against names in plain lowercase letters, digits and spaces, with "&" spelled
# out and apostrophes dropped. Bounded so a chain's name inside a longer word or
# another business's name doesn't count.
CHAINS = either(
    # Books, music and hobbies
    r"\bbarnes and nobles?\b|\bbooks ?a ?million\b|^half price books|^2nd and charles",
    r"^book warehouse|^hudson (news|booksellers)|^ink by hudson|^scholastic book",
    r"^lifeway|^family christian|^mardell?\b|\bfolletts?\b(?! house)|\bneebo\b|^hastings( ent|$)",
    r"^guitar center|^music and arts$|^fye$|^gamestop|\bgamestop$|^vintage stock|^entertainmart",
    r"^michaels( stores?| arts.*| headquarters)?$|^hobby ?lobby|^jo ?anns?( fabrics?.*| stores?.*| plaza)?$",
    r"^(dick )?blick( art.*| utrecht)?$|^ac moore|^hobbytown|^woodcraft\b|^jerrys artarama",
    # Paint and craft franchises, and gallery chains
    r"\bpainting with a twist\b|\bpinots palette\b|^wine and design\b|\bboard and brush\b",
    r"^ar workshop|^bottle and bottega|^color me mine|^pinspiration|\bgreat frame up\b|^lik fine art|^wentworth gallery",
    r"^grand bohemian gallery|^dtr modern|^park west gallery|^martin lawrence galler",
    # Movie theaters and comedy
    r"\bamc\b|\bregals?\b|\bcinemark|^century (\d+$|theat|lakewood|cinema)|^marcus (?!center)|\bmarcus (theat|cinema)",
    r"\bcinepolis\b|^showcase cinema|^alamo drafthouse|^carmike|^b and b\b.*(theat|cinema)",
    r"^studio movie grill|^movie tavern|^ipic\b|^bow ?tie cinema|^flix brewhouse|^apple cinemas",
    r"^star cinema grill|^harkins|^landmark theat|^landmarks .*(theat|cinema)|^rooftop cinema club",
    r"^silverspot|^ncg\b|^phoenix theat|^muvico|^malco\b|^flagship cinema|^marquee cinema",
    r"^golden ticket cinema|^celebration cinema|^cmx\b|^reading (movies|cinema)|^look dine",
    r"^united artists|^arclight|^hollywood theaters$|^premiere (cinema|theatre) \d|^uec\b|\bimax\b",
    r"^(the )?murder mystery (co|company)$|^school of rock|^funny bone|^diva royale",
    # Drinks
    r"^gordon biersch|^rock bottom (rest|brew)|^coopers hawk|^bricktown brew|^bjs (rest|brew)",
    r"^iron hill brew|^ram restaurant|^granite city (food|brew)|^city winery\b|^anheuser ?busch",
    r"^(molson|miller) ?coors|^ole smoky|^total wine|^world of beer",
    # Food, cafés and markets
    r"^starbucks|^dunkin|^tim hortons?|^mcdonalds$|^caribou coffee|^dutch bros|^scooters coffee",
    r"^biggby|^panera|^7 brew\b|^peets|^krispy k|^einstein|^barnies|^gnc\b|\bvitamin shoppe\b",
    r"^sprouts( farmers market.*)?$|^fresh thyme|^bomgaars|^earth fare|^natural grocers",
    r"^whole foods|^trader joe|^aldis?\b|^lidl\b|^95 nutrition|^complete nutrition|^nutrishop",
    # Gifts
    r"\bhallmark\b|^spencers?( gifts)?$|\byankee candle\b|^things remembered|^edible arrangements",
    r"^hickory farms|\bgo calendars?\b|^calendar club|^brookstone$|^box ?lunch$|^little green apple",
    r"^harry and david|^disney store|\bpapyrus$|^christmas tree shops?$|^goodwill\b(?! theat)",
    r"^ten thousand villages|^(the )?paper store$|^(bath and body works|white barn)$|^cracker barrel",
    r"^fuego\b|^attic salt|^american greetings|^cardvault|^davidstea|^teavana|^sees cand",
    r"^rocky mountain chocolate|^lindt\b|^godiva|^neuhaus|^loris gifts|^travel ?traders|^cardsmart",
    r"^flying tiger copenhagen|^swoozies|^as seen on tv|^hot topic|^tuesday morning|^earthbound trading",
    r"^tervis|^savannah bee|^showcase$|^alvins island|^sunsations|^(super )?wings$|beachwear$",
    r"^rally house|^brighton collectibles|^pepper palace|^miniso|\bduty free\b|^claires$",
    r"^piercing pagoda|^beef jerky|^popshelf|^old navy|^fossil$|^champs sports|^jd sports|^stockx",
    r"^pokemon center|^universal studios store",
    # Attractions
    r"^ripleys\b|^guinness world|^hollywood wax|^wonderworks\b|^museum of (illusions|ice cream)",
    r"^madame tussauds|^color factory|^medieval torture",
)

# Not the kind of place its category says, or not one a visitor would go for.
THEATER = r"theat(er|re)|playhouse|opera house|performing arts (center|centre)|(center|centre|hall) for (the )?performing arts"
NOT = {
    # College and textbook stores, church reading rooms, and offices.
    "books": either(
        r"\b(univ|universit(y|ies)|colleges?|campus|students?)\b(?! (street|st|ave|avenue|hill|town|square)\b)"
        r".*\b(books?|book ?(store|shop|center)|store|stores|shop|supply|connection|corner|text)\b",
        r"\b(book ?store|store|shop) (at|of) .*\b(universit|college)",
        r"\b[a-z]+ state (student )?book ?store\b|\bcampus ?store\b|^campus (connection|corner|text)$",
        r"\bstudent (center|union|book)|\btext ?books?\b|\bbook ?holders\b",
        r"^(uconn|cu|uw\w*|umw|wsu|msu|osu|ksu|lsu|psu|isu|usc|ucf|suny) .*\b(book ?store|store|shop)\b",
        r"\bchristian science\b|\boffice (supply|equipment)\b|\bpress office\b",
        r"\bgovernment printing\b|\bdistribution center\b|\bbook award\b|\bbook fairs?\b",
    ),
    # Performers, festivals, organizers, districts, and halls for hire.
    "music venue": either(
        r"\bfest(ival)?s?\b(?!.*\b(hall|stage|center|theat))",
        r"\b(orchestra|symphony|philharmonic|chorus|choir|chorale|singers|ensemble|sinfonia)\b(?!.*\b(center|hall|space)\b)",
        r"\b(society|association|foundation)\b(?! hall)|\bopera$|\bband$|\bknights of columbus\b",
        r"\b(concert|music|speakers?|acoustic|summer) series\b|\bcamps?\b|\bmarathon\b|\btrunk or treat\b",
        r"^(the |historic |discover )*downtown\b(?!.*\b(music|hall|theat|stage|lounge|live))|\bdowntown$",
        r"\b(cultural|historic|entertainment|arts|style|silos|depot|river) district\b|\bdistrict in downtown\b",
        r"\b(events?|weddings?|banquets?|conference|convention|expo)\b(?!.*\b(music|concerts?|live)\b)"
        r"(?<!music and event)(?<!music and events)",
        r"\b(entertainment|productions?|management|presents$|promotions|booking|agency|rentals?|parking)\b"
        r"(?!.*\b(hall|theat|center|stage))",
        r"\b(rehearsal|recording|dance|art|music appreciation) studios?\b|\bstudios$|^studio \d+$",
        r"\b(school|academy|lessons?|institute)\b(?!.*\b(theat|auditorium|center|hall))",
        r"\b(baptist|methodist|lutheran|presbyterian|episcopal|catholic)\b|\bvfw\b|\belks\b",
        r"\b(stadium|arena|ballpark|coliseum|civic center|community center)\b",
        r"\b(apartments|coworking|marketing|campground|casino)\b|\bfield$",
        r"\bpark$|\b(town|public|city) square\b|\bvisitors?\b",
    ),
    "theater": either(
        r"^(?!academy of music$).*\b(school|academy|institute|lessons?|education|department|classes"
        r"|ministry|conservatory)\b(?!.*\b(theat|playhouse|center for))",
        r"\bdepartment\b|\b(high|middle|elementary|junior high) school\b|\bschool of\b",
        r"\b(dance|dancers|ballet)\b(?!.*\b(theat|cent(er|re)\b|place|space))|\birish danc",
        r"\b(acting|actors?|dance|music) studios?\b|\btours?\b|\bfountain$|\bsection \d",
        # Unnamed park and campus structures.
        r"^(the )?(outdoor |park )?(amph?ith?eat(er|re)|auditorium|stage|theat(er|re)|band ?shell|bandstand)$",
        r"\bband ?shell\b|\bbandstand\b|^council ring$|\bcampfire\b|\boutdoor classroom\b",
    ),
    "cinema": either(r"\bsection \d|\bvisitor center\b|\bhome theat"),
    # Coin, card, smoke and drug shops, jewelers, florists, and hospital gift shops.
    "gifts": either(
        r"\bcoins?\b|\bnumis|\bbullion\b|\bprecious metals?\b|\bcurrency\b|\bgold (and )?silver\b",
        r"\bgold exchange\b|\bstamps? and\b|\band stamps?\b",
        r"\b(sports?|trading|baseball|cardboard) ?cards?\b|\bcards?\b(?!.*\bgifts?\b)|\bsportscards?\b",
        r"\btcg\b|\bpok[ei]|\bgam(es?|ing)\b|\bcomics?\b|\bsports\b|\bmemorabilia\b|\bhobby\b",
        r"\bcollect[ia]bles?\b(?!.*\b(gifts?|antiques?|christmas)\b)(?<!gifts and collectibles)"
        r"(?<!antiques and collectibles)(?<!christmas and collectibles)",
        r"\b(cannabis|dispensary|smoke|vapes?|vapor|weed|edibles|cbd)\b",
        r"\b(hospital|medical|healthcare|hospice)\b|\b(convenience|pharmacy|airport|deli|gas)\b",
        r"\bjewel(er|ers|ry|lers?|lery)\b(?!.*\bgifts?\b)(?<!gifts and jewelry)|\bflorists?\b|\bballoons?\b",
        r"\w{4,}com$|\bgift baskets?\b|\b(team|pro) (store|shop)\b|\bpromotional\b|\bauthentics\b",
    ),
    "museum": either(
        r"^(?!.*\bmuseum\b).*\b(visitors?|nature|welcome) cent(er|re)\b|\bcondos?\b|\bart dealer\b|^parks?$|\bparks$",
    ),
    "maker": either(
        r"\btours\b|\btour$|\btrail$|\bprocessing\b|\bliquors?\b(?!.*\bdistill)|\bcoach co\b"
    ),
    "gallery": either(r"\babstract company\b|\btattoo|\btitle company\b"),
    "market": either(r"\brunning company\b|\bfood mart\b"),
}
RECORDS = re.compile(r"\b(records|vinyl)\b(?!.*\b(cards?|center|office)\b)")


def kind_of(name, kind):
    """The kind a venue counts as, or None if it shouldn't count."""
    name = words(name)
    if CHAINS.search(name):
        return None
    # Overture files many theaters as music venues, and record shops as either
    # those or gift shops.
    if kind == "music venue" and re.search(THEATER, name):
        kind = "theater"
    elif kind == "music venue" and re.search(r"\bcinemas?\b", name):
        kind = "cinema"
    elif kind == "music venue" and re.search(r"\b(center|centre) for the arts\b", name):
        kind = "arts center"
    elif kind in ("gifts", "music venue") and RECORDS.search(name):
        kind = "music"
    unfit = NOT.get(kind)
    return None if unfit and unfit.search(name) else kind


# Overture files offices, squares, statues and halls for hire as music venues. One counts
# only if its name says music or nightlife or OpenStreetMap has a bar, club or venue by that
# name within this many miles.
MUSICAL = re.compile(
    r"\b(music|concerts?|recital|jazz|blues|opry|honky ?tonks?|live|listening rooms?|(piano|pickin|music) parlor|parlor room|speakeasy|songwriters?"
    r"|acoustic|sound ?stage|cabaret|piano bar|dueling pianos?|rock club|jukes?|juke joint"
    r"|open mic|lounge|tavern|saloon|night ?club|supper club|bar|pub|coffee ?house|roadhouse|levitt)\b"
    r"(?!.*\b(departments?|building|hall of fame|museum|row|formal|friends|publishing|group|therapy"
    r"|inc|llc|series|studios?|camps?)\b)"
)
NOT_MUSICAL = re.compile(r"^(friends of|live nation|facebook)\b|\blive (work|oak)\b|\bhall of fame\b")
NIGHTLIFE_APART = 0.15


def is_musical(name):
    name = words(name)
    return bool(MUSICAL.search(name)) and not NOT_MUSICAL.search(name)


def same_night_spot(a, b):
    """Whether two nearby names, by full_name, are one bar or venue."""
    short, long = sorted(("".join(a), "".join(b)), key=len)
    return short == long and bool(short) or len(short) >= 5 and long.startswith(short)


# Grocery shops that OpenStreetMap's co-ops can be. The rest are gas stations, farm
# suppliers and the like.
COOP_SHOPS = {"supermarket", "greengrocer", "grocery", "health_food", "food", "organic", "farm"}


# Names too common to show that two venues of different kinds are the same place.
COMMON = re.compile(
    r"^(main ?st(reet)?|downtown|broadway|the|art|arts|antiques?|music|gallery|museum|studio"
    r"|theater|hall|center|market|depot|store|gift|gifts|shop|book|books|village|square|house"
    r"|city|town|park|old|and|of|on|at|performing|fine|cinema|county|historical|society)+$"
)


# Museums and gift shops often stand side by side, so being close isn't enough to merge
# two of them from different sources. They must also share a word besides these.
SHARE_WORD = {"museum", "gifts"}
PLAIN_WORDS = set(
    "the a an and of at in on for museum museums gallery center society historical historic"
    " history heritage house home old art arts national county state city town gift gifts shop"
    " shoppe store boutique co company llc inc".split()
)


def share_word(a, b):
    """Whether two venues, by full_name, share a distinctive word."""
    return bool(set(a) & set(b) - PLAIN_WORDS)


# OpenStreetMap maps each building of an open-air museum as a museum of its own. This many
# close together, none named like a museum, are one.
EXHIBITS, EXHIBITS_APART = 5, 0.1
NAMED_MUSEUM = re.compile(
    r"muse|histor|societ|galler|memorial|heritage|science|\barts?\b|cent(er|re)\b|hall of fame"
)


def is_exhibit(name, kind):
    return kind == "museum" and not NAMED_MUSEUM.search(words(name))


def full_name(name):
    """A name that reads the same however a source spells it."""
    name = re.sub(r"\btheatre", "theater", re.sub(r"\bcentre\b", "center", plain(name)))
    return re.sub(r"\b(the|historic|llc|inc|ltd|co)\b", " ", name).split()


def same_place(a, b):
    """Whether two nearby venues of different kinds, by full_name, are one place."""
    short, long = sorted((a, b), key=len)
    if not short or COMMON.match("".join(short)) or len("".join(short)) < 6:
        return False
    if short == long:
        return True
    # One word is often just the town's name, as in "Woodstock" and "Woodstock Museum".
    return len(short) > 1 and any(
        long[i : i + len(short)] == short for i in range(len(long) - len(short) + 1)
    )
