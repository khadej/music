#pragma once

#include <string>

struct Song
{
    int id;
    std::string title;
    std::string artist;
    int duration;
    std::string file = "";
};

struct Node
{
    Song song;
    Node* next;

    Node(const Song& s) : song(s), next(nullptr) {}
};

class Playlist
{
private:
    Node* head = nullptr;
    Node* tail = nullptr;
    int count = 0;

    Song history[5];
    int historySize = 0;

    std::string quote(const std::string& s) const;
    std::string songJson(const Song& s) const;
    std::string lower(std::string s) const;
    bool exists(int id) const;
    int totalDuration() const;

    std::string stateJson(
        bool ok = true,
        const std::string& msg = ""
    ) const;

public:
    Playlist() = default;
    ~Playlist();

    Playlist(const Playlist&) = delete;
    Playlist& operator=(const Playlist&) = delete;

    std::string add(const Song& s, const std::string& pos);
    std::string remove(int id);
    std::string play();
    std::string search(const std::string& query) const;
    std::string updateDuration(int id, int duration);
    std::string state() const;
};