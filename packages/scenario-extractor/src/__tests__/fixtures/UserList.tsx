import React from "react";

interface User {
  id: string;
  name: string;
  role: string;
}

interface UserListProps {
  users: User[];
  showRoles: boolean;
}

export function UserList({ users, showRoles }: UserListProps) {
  return (
    <div className="flex flex-col gap-2">
      {users.map((user) => (
        <div key={user.id} className="flex items-center gap-2 px-3 py-2">
          <span style={{ fontWeight: 600 }}>{user.name}</span>
          {showRoles && (
            <span style={{ fontSize: 12, color: "#64748b" }}>{user.role}</span>
          )}
        </div>
      ))}
    </div>
  );
}
