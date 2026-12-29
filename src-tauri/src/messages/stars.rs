use super::*;

// A gift inside a message. Its picture is the attachment of the message.
#[derive(Clone, Serialize)]
pub struct Present {
    kind: &'static str,
    // The name of a unique gift.
    title: String,
    from: String,
    to: String,
    note: String,
    entities: Vec<Value>,
    stars: i64,
    months: i64,
    days: i64,
    paint: Option<Paint>,
    refunded: bool,
    // Of a gift that can be looked at closer.
    facts: Value,
    giver: Value,
    owner: Value,
    pub own: Option<Own>,
    converted: bool,
    dropped: bool,
}
// What the receiver may do with a gift. The window shows it, and what it asks for is
// compared with the same numbers.
#[derive(Clone, Serialize)]
pub struct Own {
    pub id: String,
    hidden: bool,
    // So many stars Telegram gives for it, 0 if it cannot be changed for them.
    pub sell: i64,
    // The last moment for that, 0 if it is not known.
    until: i64,
    pub drop: bool,
}
impl Own {
    // The time for it may have come to an end since it was shown.
    pub fn price(&self) -> i64 {
        let late = self.until > 0 && crate::archive::now() >= self.until;
        if late {
            0
        } else {
            self.sell
        }
    }
}
// What becomes of an own gift.
#[derive(Clone, Copy, PartialEq)]
pub enum Fate {
    Sold,
    Dropped,
    Shown(bool),
}
impl Fate {
    pub fn of(q: &Value) -> Option<Self> {
        Some(match kind(q) {
            "sellGift" => Self::Sold,
            "deleteGift" => Self::Dropped,
            "toggleGiftIsSaved" => Self::Shown(q["is_saved"] == true),
            _ => return None,
        })
    }
}
impl Model {
    // Only what was shown can be sold or deleted, for the price that was shown, and once.
    pub(super) fn own_gift(&self, id: &str) -> Option<&Own> {
        let going = |(one, fate): &(String, Fate)| one == id && !matches!(fate, Fate::Shown(_));
        if self.parting.values().any(going) || self.dialogs.spent.contains_key(id) {
            return None;
        }
        let mut told = self.thread.rows.values().filter_map(|m| m.gift.as_ref());
        self.owned
            .get(id)
            .or_else(|| told.find_map(|g| g.own.as_ref().filter(|o| o.id == id)))
    }
    // Telegram has done it: the list and the message in the open chat know that at once.
    pub(super) fn settled(&mut self, id: &str, fate: Fate) {
        if let Fate::Shown(shown) = fate {
            if let Some(o) = self.owned.get_mut(id) {
                o.hidden = !shown;
            }
        } else {
            self.owned.remove(id);
            self.dialogs.spent.insert(id.into(), fate == Fate::Sold);
        }
        for g in self
            .thread
            .rows
            .values_mut()
            .filter_map(|m| m.gift.as_mut())
        {
            let Some(o) = g.own.as_mut().filter(|o| o.id == id) else {
                continue;
            };
            match fate {
                Fate::Shown(shown) => o.hidden = !shown,
                _ => {
                    g.converted = fate == Fate::Sold;
                    g.dropped = fate == Fate::Dropped;
                    g.own = None;
                }
            }
            self.dirty = true;
        }
    }
}
pub fn own(r: &Value, date: i64, dialogs: &Dialogs) -> Option<Own> {
    let id = string(&r["received_gift_id"]);
    let gone = ["was_refunded", "was_converted", "was_upgraded"]
        .iter()
        .any(|was| r[was] == true);
    if id.is_empty() || gone || dialogs.spent.contains_key(id) {
        return None;
    }
    let sell = num(&r["sell_star_count"]);
    let until = match dialogs.sell_period {
        period if period > 0 && sell > 0 => date + period,
        _ => 0,
    };
    let mut own = Own {
        id: id.into(),
        hidden: r["is_saved"] != true,
        sell,
        until,
        drop: r["can_be_deleted"] == true,
    };
    own.sell = own.price();
    Some(own)
}
// Somebody who has a profile here. Without a name there is nobody to show.
pub fn someone(sender: &Value, dialogs: &Dialogs) -> Value {
    let name = dialogs.name(sender);
    if name.is_empty() {
        return Value::Null;
    }
    let id = num(&sender["user_id"]) + num(&sender["chat_id"]);
    json!({"id":id,"name":name,"avatar":dialogs.face(id)})
}
// What is known about a gift itself, wherever it was met.
pub fn facts(g: &Value, unique: bool, dialogs: &Dialogs) -> Value {
    if !unique {
        let limits = &g["overall_limits"];
        return json!({"total":num(&limits["total_count"]),"left":num(&limits["remaining_count"])});
    }
    let traits: Vec<_> = [("Модель", "model"), ("Фон", "backdrop"), ("Узор", "symbol")]
        .iter()
        .filter(|(_, key)| !string(&g[key]["name"]).is_empty())
        .map(|(label, key)| {
            let rarity = &g[key]["rarity"];
            let rare = match kind(rarity) {
                "upgradedGiftAttributeRarityUncommon" => "необычный".into(),
                "upgradedGiftAttributeRarityRare" => "редкий".into(),
                "upgradedGiftAttributeRarityEpic" => "эпический".into(),
                "upgradedGiftAttributeRarityLegendary" => "легендарный".into(),
                _ if num(&rarity["per_mille"]) > 0 => {
                    let n = num(&rarity["per_mille"]);
                    let tenth = if n % 10 > 0 {
                        format!(",{}", n % 10)
                    } else {
                        String::new()
                    };
                    format!("{}{tenth}%", n / 10)
                }
                _ => String::new(),
            };
            json!({"label":label,"name":g[key]["name"],"rare":rare})
        })
        .collect();
    let first = &g["original_details"];
    let mut owner = someone(&g["owner_id"], dialogs);
    if owner.is_null() && !string(&g["owner_name"]).is_empty() {
        owner = json!({"id":0,"name":g["owner_name"]});
    }
    json!({"owner":owner,"address":g["owner_address"],"traits":traits,"name":g["name"],
        "issued":num(&g["total_upgraded_count"]),"total":num(&g["max_upgraded_count"]),
        "sale":num(&g["resale_parameters"]["star_count"]),"burned":g["is_burned"] == true,
        "first":first.is_object().then(||json!({"from":someone(&first["sender_id"],dialogs),"to":someone(&first["receiver_id"],dialogs),
            "date":first["date"],"text":first["text"]["text"]}))})
}
impl Present {
    pub fn parse(c: &Value, out: bool, date: i64, dialogs: &Dialogs) -> Option<Self> {
        let g = &c["gift"];
        let kind = match kind(c) {
            "messageGift" => "gift",
            "messageUpgradedGift" => "unique",
            "messageRefundedUpgradedGift" => "gift",
            "messageGiftedPremium" | "messagePremiumGiftCode" => "premium",
            "messageGiftedStars" => "stars",
            _ => return None,
        };
        let person = |sender: &str, id: &str| {
            if c[sender].is_object() {
                dialogs.name(&c[sender])
            } else {
                dialogs.name(&json!({"user_id":num(&c[id])}))
            }
        };
        let went = |sold| dialogs.spent.get(string(&c["received_gift_id"])).copied() == Some(sold);
        Some(Self {
            kind,
            title: if kind == "unique" {
                format!("{} #{}", string(&g["title"]), num(&g["number"]))
            } else {
                String::new()
            },
            from: if out {
                String::new()
            } else {
                person("sender_id", "gifter_user_id")
            },
            to: person("receiver_id", "receiver_user_id"),
            note: string(&c["text"]["text"]).into(),
            entities: list(&c["text"]["entities"]).to_vec(),
            stars: num(&g["star_count"]) + num(&c["star_count"]),
            months: num(&c["month_count"]),
            days: num(&c["day_count"]),
            paint: if kind == "unique" {
                Paint::unique(g)
            } else {
                Paint::gift(&g["background"], &Value::Null)
            },
            facts: match super::kind(c) {
                "messageGift" => facts(g, false, dialogs),
                "messageUpgradedGift" => facts(g, true, dialogs),
                _ => Value::Null,
            },
            giver: someone(&c["sender_id"], dialogs),
            owner: someone(&c["receiver_id"], dialogs),
            own: own(c, date, dialogs),
            converted: c["was_converted"] == true || went(true),
            dropped: went(false),
            refunded: c["was_refunded"] == true || super::kind(c) == "messageRefundedUpgradedGift",
        })
    }
}

// The purchase of stars that the user is looking at.
pub struct Checkout {
    form: String,
    invoice: Value,
    // Only one payment at a time, a second press must not pay twice.
    paying: bool,
}
// Why Telegram refused, and its own code for a report about a problem.
fn refusal(v: &Value) -> Value {
    let text = string(&v["message"]);
    let upper = text.to_uppercase();
    let has = |words: &[&str]| words.iter().any(|w| upper.contains(w));
    let reason = if v["code"] == 429 || has(&["FLOOD", "TOO MANY REQUESTS"]) {
        "limit"
    } else if has(&["TEMPORARY PASSWORD", "TMP_PASSWORD"]) {
        "password"
    } else if has(&["PASSWORD"]) {
        "wrong"
    } else if has(&["ALREADY_PAID"]) {
        "paid"
    } else if has(&["EXPIRED"]) {
        "expired"
    } else if has(&["PAYMENT_FAILED", "CREDENTIALS", "CARD"]) {
        "card"
    } else {
        "rejected"
    };
    let code: String = text
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || "_ ".contains(*c))
        .take(64)
        .collect();
    json!({"error":reason,"code":code})
}
fn secure(url: &Value) -> bool {
    string(url).starts_with("https://")
}

impl Model {
    pub(super) fn stars_query(&mut self, request: Inspect) -> Option<Query> {
        match request {
            Inspect::Market {
                gift,
                query,
                order,
                offset,
            } if gift.parse::<i64>().is_ok() && query.len() <= 256 && offset.len() <= 1024 => {
                let order = match order.as_str() {
                    "price" => "giftForResaleOrderPrice",
                    "date" => "giftForResaleOrderPriceChangeDate",
                    "number" => "giftForResaleOrderNumber",
                    _ => return None,
                };
                Some(Query::Ask(
                    json!({"@type":"searchGiftsForResale","gift_ids":[gift],"query":query.trim(),"order":{"@type":order},
                        "reverse_order":false,"for_crafting":false,"for_stars":true,"for_grams":false,"for_fragment":false,
                        "attributes":[],"offset":offset,"limit":30}),
                    Step::Market,
                ))
            }
            Inspect::Ledger { way, offset } if offset.len() <= 1024 => {
                let direction = match way.as_str() {
                    "in" => json!({"@type":"transactionDirectionIncoming"}),
                    "out" => json!({"@type":"transactionDirectionOutgoing"}),
                    _ => Value::Null,
                };
                Some(Query::Ask(
                    json!({"@type":"getStarTransactions","owner_id":{"@type":"messageSenderUser","user_id":self.dialogs.me()},
                        "subscription_id":"","direction":direction,"offset":offset,"limit":30}),
                    Step::Ledger,
                ))
            }
            Inspect::Offers { friend } => Some(Query::Ask(
                if friend == 0 {
                    json!({"@type":"getStarPaymentOptions"})
                } else {
                    json!({"@type":"getStarGiftPaymentOptions","user_id":friend})
                },
                Step::Offers(friend),
            )),
            // The price must be the one that Telegram offered and the user has seen.
            Inspect::Checkout {
                friend,
                stars,
                currency,
                amount,
            } => {
                if !self
                    .offers
                    .contains(&(friend, stars, currency.clone(), amount))
                    || self.checkout.as_ref().is_some_and(|c| c.paying)
                {
                    return None;
                }
                let mut purpose = json!({"@type":"telegramPaymentPurposeStars",
                    "currency":currency,"amount":amount,"star_count":stars,"chat_id":0});
                if friend != 0 {
                    purpose = json!({"@type":"telegramPaymentPurposeGiftedStars",
                        "currency":currency,"amount":amount,"star_count":stars,"user_id":friend});
                }
                let invoice = json!({"@type":"inputInvoiceTelegram","purpose":purpose});
                Some(Query::Ask(
                    json!({"@type":"getPaymentForm","input_invoice":invoice,"theme":null}),
                    Step::Checkout(invoice, amount),
                ))
            }
            Inspect::Premium => Some(Query::Ask(
                json!({"@type":"getPremiumState"}),
                Step::Premium,
            )),
            // Only an invoice that Telegram itself has offered.
            Inspect::Subscribe { name } => {
                let price = *self.plans.get(&name)?;
                if self.checkout.as_ref().is_some_and(|c| c.paying) {
                    return None;
                }
                let invoice = json!({"@type":"inputInvoiceName","name":name});
                Some(Query::Ask(
                    json!({"@type":"getPaymentForm","input_invoice":invoice,"theme":null}),
                    Step::Checkout(invoice, price),
                ))
            }
            Inspect::Pay {
                form,
                credentials,
                saved,
                save,
                password,
            } => {
                let c = self
                    .checkout
                    .as_mut()
                    .filter(|c| c.form == form && !c.paying)?;
                let credentials = match (credentials, saved) {
                    (Some(data), None)
                        if data.len() <= 65_536
                            && serde_json::from_str::<Value>(&data)
                                .is_ok_and(|v| v.is_object()) =>
                    {
                        json!({"@type":"inputCredentialsNew","data":data,"allow_save":save})
                    }
                    (None, Some(id)) if !id.is_empty() => {
                        json!({"@type":"inputCredentialsSaved","saved_credentials_id":id})
                    }
                    _ => return None,
                };
                c.paying = true;
                let pay = json!({"@type":"sendPaymentForm","input_invoice":c.invoice,"payment_form_id":c.form,
                    "order_info_id":"","shipping_option_id":"","credentials":credentials,"tip_amount":0});
                Some(match password {
                    // A saved card is protected by the password of the account.
                    Some(password) => Query::Ask(
                        json!({"@type":"createTemporaryPassword","password":password,"valid_for":600}),
                        Step::Unlock(pay),
                    ),
                    None => Query::Ask(pay, Step::Pay),
                })
            }
            _ => None,
        }
    }
    fn market(&mut self, v: &Value) -> Value {
        let mut items = vec![];
        for sale in list(&v["gifts"]) {
            let g = &sale["gift"];
            let deal = &g["resale_parameters"];
            let stars = num(&deal["star_count"]);
            let name = string(&g["name"]);
            // Own gifts are not bought, and TON or the blockchain is not paid from here.
            if stars <= 0
                || name.is_empty()
                || deal["gram_only"] == true
                || g["uses_on_chain_resale"] == true
                || !string(&sale["received_gift_id"]).is_empty()
            {
                continue;
            }
            let Some(sticker) = self.sticker(&g["model"]["sticker"]) else {
                continue;
            };
            self.market.insert(name.into(), stars);
            items.push(json!({"name":name,"title":g["title"],"number":g["number"],"stars":stars,"sticker":sticker,
                "model":g["model"]["name"],"backdrop":g["backdrop"]["name"],"symbol":g["symbol"]["name"],
                "paint":Paint::unique(g)}));
        }
        json!({"items":items,"total":v["total_count"],"next":v["next_offset"]})
    }
    pub(super) fn stars_result(&mut self, step: Step, v: &Value) -> Option<Query> {
        let error = kind(v) == "error";
        if matches!(step, Step::Pay | Step::Unlock(_)) {
            if let Some(c) = self.checkout.as_mut() {
                c.paying = matches!(step, Step::Unlock(_)) && !error;
            }
        }
        if error {
            return Some(Query::Ready(refusal(v)));
        }
        Some(Query::Ready(match step {
            Step::Unlock(pay) => return Some(Query::Ask(pay, Step::Pay)),
            Step::Market => self.market(v),
            Step::Ledger => self.ledger(v),
            Step::Offers(friend) => {
                let offers: Vec<_> = list(&v["options"])
                    .iter()
                    .filter(|o| num(&o["star_count"]) > 0 && num(&o["amount"]) > 0)
                    .map(|o| {
                        let currency = string(&o["currency"]).to_owned();
                        self.offers
                            .insert((friend, num(&o["star_count"]), currency.clone(), num(&o["amount"])));
                        json!({"stars":o["star_count"],"currency":currency,"amount":o["amount"],"more":o["is_additional"]})
                    })
                    .collect();
                offers.into()
            }
            Step::Premium => {
                let options: Vec<_> = list(&v["payment_options"])
                    .iter()
                    .map(|o| {
                        let p = &o["payment_option"];
                        let link = &p["payment_link"];
                        // Without a link the option is sold only by a store of applications.
                        let (way, name) = match kind(link) {
                            "internalLinkTypeInvoice" => ("invoice", string(&link["invoice_name"])),
                            "internalLinkTypeBotStart"
                                if string(&link["bot_username"]).eq_ignore_ascii_case("PremiumBot") =>
                            {
                                ("bot", string(&link["start_parameter"]))
                            }
                            _ => ("", ""),
                        };
                        if way == "invoice" && !name.is_empty() {
                            self.plans.insert(name.into(), num(&p["amount"]));
                        }
                        json!({"months":p["month_count"],"currency":p["currency"],"amount":p["amount"],
                            "discount":p["discount_percentage"],"now":o["is_current"]==true,"change":o["is_upgrade"]==true,
                            "way":way,"name":name})
                    })
                    .collect();
                let state = &v["state"];
                json!({"text":string(&state["text"]),"entities":list(&state["entities"]),"options":options})
            }
            Step::Checkout(invoice, price) => {
                let t = &v["type"];
                let bill = &t["invoice"];
                let form = string(&v["id"]);
                if kind(t) != "paymentFormTypeRegular" || form.is_empty() {
                    return Some(Query::Ready(json!({"error":"rejected","code":kind(t)})));
                }
                // A subscription goes on by itself, the user has to agree to that.
                let renews = string(&bill["recurring_payment_terms_of_service_url"]).to_owned();
                // Telegram does not ask for these when it sells stars, and there is no form for them.
                let extra = [
                    "need_name",
                    "need_phone_number",
                    "need_email_address",
                    "need_shipping_address",
                    "is_flexible",
                ]
                .iter()
                .any(|k| bill[*k] == true)
                    || !renews.is_empty() && kind(&invoice) != "inputInvoiceName";
                if extra {
                    return Some(Query::Ready(
                        json!({"error":"rejected","code":"ORDER_INFO"}),
                    ));
                }
                self.checkout = Some(Checkout {
                    form: form.into(),
                    invoice,
                    paying: false,
                });
                let p = &t["payment_provider"];
                let provider = match kind(p) {
                    "paymentProviderSmartGlocal" => {
                        json!({"kind":"smart","token":p["public_token"],"url":p["tokenize_url"],"test":bill["is_test"]})
                    }
                    "paymentProviderStripe" => {
                        json!({"kind":"stripe","token":p["publishable_key"],"country":p["need_country"],"zip":p["need_postal_code"],"name":p["need_cardholder_name"]})
                    }
                    "paymentProviderOther" if secure(&p["url"]) => {
                        json!({"kind":"page","url":p["url"]})
                    }
                    _ => Value::Null,
                };
                let total: i64 = list(&bill["price_parts"])
                    .iter()
                    .map(|p| num(&p["amount"]))
                    .sum();
                json!({"id":form,"currency":bill["currency"],"total":if total > 0 {total} else {price},
                    "provider":provider,"seller":self.dialogs.name(&json!({"user_id":t["payment_provider_user_id"]})),
                    "pages":list(&t["additional_payment_options"]).iter().filter(|o|secure(&o["url"]))
                        .map(|o|json!({"title":o["title"],"url":o["url"]})).collect::<Vec<_>>(),
                    "cards":list(&t["saved_credentials"]).iter().map(|c|json!({"id":c["id"],"title":c["title"]})).collect::<Vec<_>>(),
                    "save":t["can_save_credentials"]==true && t["need_password"]!=true,
                    "terms":bill["terms_of_service_url"],"renews":renews,"test":bill["is_test"]==true})
            }
            Step::Pay => {
                // A form is good for one payment.
                if kind(v) == "paymentResult" {
                    self.checkout = None;
                }
                if v["success"] == true {
                    json!({"done":true})
                } else if secure(&v["verification_url"]) {
                    json!({"verify":v["verification_url"]})
                } else {
                    json!({"error":"rejected","code":""})
                }
            }
            _ => return None,
        }))
    }
}

// Stars may be a part of one, like 63.6.
fn amount(v: &Value) -> f64 {
    num(&v["star_count"]) as f64 + num(&v["nanostar_count"]) as f64 / 1e9
}
impl Model {
    pub(super) fn own_stars(&mut self, v: &Value) {
        let stars = Some(num(&v["star_amount"]["star_count"]));
        self.dirty |= self.stars != stars;
        self.stars = stars;
    }
    fn ledger(&mut self, v: &Value) -> Value {
        self.own_stars(v);
        let rows: Vec<_> = list(&v["transactions"])
            .iter()
            .map(|t| {
                let of = &t["type"];
                let name = kind(of).trim_start_matches("starTransactionType");
                let who = [
                    of["owner_id"].clone(),
                    of["sender_id"].clone(),
                    json!({"user_id":of["user_id"]}),
                    json!({"chat_id":of["chat_id"]}),
                ]
                .iter()
                .map(|s| someone(s, &self.dialogs))
                .find(|s| !s.is_null());
                let g = &of["gift"];
                let art = [&g["sticker"], &g["model"]["sticker"], &of["sticker"]]
                    .into_iter()
                    .find(|s| s.is_object())
                    .and_then(|s| self.sticker(s));
                json!({"id":t["id"],"stars":amount(&t["star_amount"]),"date":t["date"],"refund":t["is_refund"],
                    "kind":name,"who":who,"sticker":art,"title":of["product_info"]["title"],
                    "count":num(&of["message_count"]) + num(&of["month_count"])})
            })
            .collect();
        json!({"balance":amount(&v["star_amount"]),"items":rows,"next":v["next_offset"]})
    }
}

#[cfg(test)]
mod tests;
