// QA-only reference answers for code-execution activities (RunCode and the two
// checkpoints). These are never shipped to the site; they are injected into the
// Freebuff browser tab before browser-pass.js. Activities that carry an `answer`
// prop use the lesson's own answer data instead.
globalThis.__QA_SOLUTIONS = {
  "shop-checkpoint": {
    checkpoint: `local SHOP = {
    Sword = 50,
    Potion = 5,
}

local resultEvent = {
    FireClient = function(self, player, ok, newTotal)
    end,
}

local function buy(player, itemId)
    if type(itemId) ~= "string" then
        local coins = player.leaderstats.Coins
        resultEvent:FireClient(player, false, coins.Value)
        return false
    end

    local price = SHOP[itemId]
    if not price then
        local coins = player.leaderstats.Coins
        resultEvent:FireClient(player, false, coins.Value)
        return false
    end

    local coins = player.leaderstats.Coins
    if coins.Value < price then
        resultEvent:FireClient(player, false, coins.Value)
        return false
    end

    coins.Value -= price
    resultEvent:FireClient(player, true, coins.Value)
    return true, coins.Value
end`,
  },

  "save-data-hardening": {
    checkpointTodos: {
      "    -- TODO: retry": `    local delay = BASE_DELAY
    local lastError = nil
    for attempt = 1, MAX_ATTEMPTS do
        local ok, result = pcall(call)
        if ok then
            return true, result
        end
        lastError = result
        if attempt < MAX_ATTEMPTS then
            task.wait(delay)
            delay = math.min(delay * 2, MAX_DELAY)
        end
    end
    return false, lastError`,
      "    -- TODO: claimSession": `    local function readRecord(saved)
        if type(saved) == "number" then
            return { schemaVersion = 1, coins = saved }
        end
        if type(saved) == "table" then
            local oldCoins = saved.coins
            if type(oldCoins) ~= "number" then
                oldCoins = 0
            end
            return {
                schemaVersion = saved.schemaVersion or 1,
                coins = oldCoins,
                backup = saved.backup,
                lock = saved.lock,
            }
        end
        return { schemaVersion = 1, coins = 0 }
    end

    local ok, record = retry(function()
        return store:UpdateAsync(key, function(saved)
            local current = readRecord(saved)
            local lock = current.lock
            if lock and lock.jobId ~= jobId and lock.expiresAt > os.time() then
                return nil
            end
            return {
                schemaVersion = CURRENT_VERSION,
                coins = current.coins,
                backup = current.backup,
                lock = { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS },
            }
        end)
    end)
    if not ok then
        return nil
    end
    return record`,
      "    -- TODO: saveSession": `    local ok, result = retry(function()
        return store:UpdateAsync(key, function(saved)
            local current = nil
            if type(saved) == "number" then
                current = { schemaVersion = 1, coins = saved }
            elseif type(saved) == "table" then
                local oldCoins = saved.coins
                if type(oldCoins) ~= "number" then
                    oldCoins = 0
                end
                current = {
                    schemaVersion = saved.schemaVersion or 1,
                    coins = oldCoins,
                    lock = saved.lock,
                }
            end
            if not current or type(current.lock) ~= "table" or current.lock.jobId ~= jobId then
                return nil
            end
            return {
                schemaVersion = CURRENT_VERSION,
                coins = coins,
                backup = { schemaVersion = current.schemaVersion, coins = current.coins },
                lock = if release then nil else { jobId = jobId, expiresAt = os.time() + LOCK_SECONDS },
            }
        end)
    end)
    if not ok then
        return false
    end
    return result ~= nil`,
    },
    runCodeTodo: {
      marker: "    -- TODO: processReceipt",
      body: `    if receiptInfo.ProductId ~= COIN_PACK_ID then
        return Enum.ProductPurchaseDecision.NotProcessedYet
    end

    local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)
    if not player then
        return Enum.ProductPurchaseDecision.NotProcessedYet
    end

    local success, granted = pcall(function()
        return purchaseHistory:UpdateAsync(receiptInfo.PurchaseId, function(alreadyGranted)
            if alreadyGranted then
                return true
            end

            local leaderstats = player:FindFirstChild("leaderstats")
            local coins = leaderstats and leaderstats:FindFirstChild("Coins")
            if not coins then
                return nil
            end

            coins.Value += COINS_PER_PACK
            return true
        end)
    end)

    if not success or granted ~= true then
        return Enum.ProductPurchaseDecision.NotProcessedYet
    end
    return Enum.ProductPurchaseDecision.PurchaseGranted`,
    },
  },

  "collection-service": {
    runCodeTodos: {
      "    -- TODO: addCoin": "    active[coin] = true",
      "    -- TODO: removeCoin": "    active[coin] = nil",
      "    -- TODO: watchCoins": `    CollectionService:GetInstanceAddedSignal("Coin"):Connect(addCoin)
    CollectionService:GetInstanceRemovedSignal("Coin"):Connect(removeCoin)

    for _, coin in ipairs(CollectionService:GetTagged("Coin")) do
        addCoin(coin)
    end`,
    },
  },

  "client-performance": {
    runCode: `local currentCoins = 12 -- could change between frames
local totalBuilds = 0
local lastBuilt = "<nothing>"

local function buildLabel(value)
    totalBuilds += 1
    return "Coins: " .. value
end

local lastCoins = nil
for _ = 1, 60 do
    if currentCoins ~= lastCoins then
        lastCoins = currentCoins
        lastBuilt = buildLabel(currentCoins)
    end
end`,
  },

  "custom-movement": {
    runCode: `local DASH_COOLDOWN = 3

function canDash(lastDashAt, now)
    return now - lastDashAt >= DASH_COOLDOWN
end

print(canDash(10, 12))
print(canDash(10, 13))`,
  },

  "function-returns": {
    runCode: `local coins = 30

local function salePrice(price)
    return price / 2
end

print(salePrice(10))`,
  },

  functions: {
    runCode: `function cheer()
    print("Go!")
end

cheer()`,
  },

  "funnel-analysis": {
    runCode: `local STAGES = { "joined", "firstCoin", "firstUpgrade", "shopBought" }

local counts = {
    joined = 1000,
    firstCoin = 940,
    firstUpgrade = 120,
    shopBought = 15,
}

function report(stages, counts)
    local base = counts[stages[1]] or 0
    for _, stage in ipairs(stages) do
        local count = counts[stage] or 0
        print(string.format("%-14s %5d  %5.1f%%", stage, count, count / base * 100))
    end
end

report(STAGES, counts)`,
  },

  refactoring: {
    runCode: `local MINIMUM_DAMAGE = 1

local function dmg(blocking, attack, headshot)
    local damageAmount = attack
    if headshot then
        damageAmount = attack * 2
    end
    if blocking then
        damageAmount = damageAmount * 0.5
    end
    if damageAmount < MINIMUM_DAMAGE then
        return MINIMUM_DAMAGE
    end
    return damageAmount
end`,
  },

  "typed-luau": {
    runCode: `local function safeDouble(value: any): number
    if typeof(value) ~= "number" then
        return 0
    end
    return value * 2
end`,
  },

  "testing-fundamentals": {
    runCode: `local MAX_COINS = 100

local wallet = {
    coins = 0,
}

function wallet:add(n)
    self.coins = math.min(MAX_COINS, self.coins + n)
end

function wallet:remove(n)
    self.coins = math.max(0, self.coins - n)
end

check(wallet.coins == 0, "a new wallet starts at 0")
wallet:add(30)
check(wallet.coins == 30, "adding coins increases the balance")
wallet:add(1000)
check(wallet.coins == MAX_COINS, "the balance never goes over MAX_COINS")
wallet:remove(1000)
check(wallet.coins == 0, "removing coins never goes below 0")
`,
  },
};
