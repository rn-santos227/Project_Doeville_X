local function route(ctx, event)
  local subject = event.type == "noise" and event.source_id or event.target_id
  return ctx:find_path(event.position, subject)
end

local function same_point(a, b)
  return a.x == b.x and a.y == b.y
end

return {
  update = function(ctx, state, settings)
    local movement = ctx:get_movement_status()
    if movement == "unavailable" then
      return nil
    end

    local events = ctx:recall_events()
    for index, event in ipairs(events) do
      if event.id == state.event_id then
        if movement == "arrived" then
          state.waypoint = state.waypoint + 1
        elseif movement == "blocked" then
          local path = route(ctx, event)
          if path and not same_point(path[1], state.path[state.waypoint]) then
            state.path, state.waypoint = path, 1
          else
            state.waypoint = #state.path + 1
          end
        end

        if state.path[state.waypoint] then
          return state.path[state.waypoint]
        end
        ctx:forget_event(event.id)
        table.remove(events, index)
        break
      end
    end

    state.event_id, state.path, state.waypoint = nil, nil, nil
    if settings.alerts_first ~= false then
      table.sort(events, function(a, b)
        if a.type ~= b.type then
          return a.type == "alert"
        end
        return a.id < b.id
      end)
    end
    for _, event in ipairs(events) do
      local path = route(ctx, event)
      if path then
        state.event_id, state.path, state.waypoint = event.id, path, 1
        return path[1]
      end
      ctx:forget_event(event.id)
    end
    return nil
  end,
}
