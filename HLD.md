# High-Level Design (HLD)

```mermaid
flowchart LR
    subgraph Client
      HR[HR User / API Client]
    end

    subgraph Backend[Express Server]
      API[REST Endpoints]
    end

    subgraph DB[(SQLite DB)]
      EMP[(employees)]
      LEAVE[(leaves)]
    end

    HR -->|HTTP JSON| API
    API -->|SQL| DB
    DB --> API
```

**Scaling (50 → 500 employees):**
- Swap SQLite for Postgres/MySQL; use a connection pool.
- Containerize the service; run multiple replicas behind a load balancer (NGINX).
- Add indexes on `employees.email`, `leaves.employeeId`, `leaves.startDate`.
- Move business-day calculation to a shared util with a holidays table if needed.
- Introduce auth (JWT) and RBAC for HR/admin endpoints.
- Rate limiting & request validation already handled (zod); add caching for balances.
