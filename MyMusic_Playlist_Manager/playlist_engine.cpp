
#include "playlist_engine.h"

#include <iostream>
#include <string>
#include <sstream>
#include <vector>
#include <cctype>

using namespace std;


// Convert text to lowercase
string Playlist::lower(string text) const
{
    for (int i = 0; i < text.length(); i++)
    {
        text[i] = tolower((unsigned char)text[i]);
    }

    return text;
}


// Escape special characters for JSON
string Playlist::quote(const string& text) const
{
    string result = "\"";

    for (int i = 0; i < text.length(); i++)
    {
        if (text[i] == '"' || text[i] == '\\')
        {
            result += '\\';
        }

        if (text[i] == '\n')
            result += "\\n";
        else if (text[i] == '\r')
            result += "\\r";
        else
            result += text[i];
    }

    result += "\"";

    return result;
}


// Convert song to JSON
string Playlist::songJson(const Song& s) const
{
    string result = "{";

    result += "\"id\":" + to_string(s.id) + ",";
    result += "\"title\":" + quote(s.title) + ",";
    result += "\"artist\":" + quote(s.artist) + ",";
    result += "\"duration\":" + to_string(s.duration) + ",";
    result += "\"file\":" + quote(s.file);

    result += "}";

    return result;
}


// Check if song ID exists
bool Playlist::exists(int id) const
{
    Node* current = head;

    while (current != nullptr)
    {
        if (current->song.id == id)
            return true;

        current = current->next;
    }

    return false;
}


// Calculate total playlist duration
int Playlist::totalDuration() const
{
    int total = 0;

    Node* current = head;

    while (current != nullptr)
    {
        total += current->song.duration;
        current = current->next;
    }

    return total;
}


// Return playlist information as JSON
string Playlist::stateJson(bool ok, const string& msg) const
{
    string result = "{";

    result += "\"ok\":";
    result += (ok ? "true" : "false");

    result += ",\"message\":" + quote(msg);
    result += ",\"songs\":[";

    Node* current = head;

    while (current != nullptr)
    {
        result += songJson(current->song);

        if (current->next != nullptr)
            result += ",";

        current = current->next;
    }

    result += "],";

    result += "\"count\":" + to_string(count) + ",";
    result += "\"totalDuration\":" + to_string(totalDuration()) + ",";
    result += "\"history\":[";

    for (int i = 0; i < historySize; i++)
    {
        result += songJson(history[i]);

        if (i < historySize - 1)
            result += ",";
    }

    result += "]}";

    return result;
}


// Destructor
Playlist::~Playlist()
{
    Node* current = head;

    while (current != nullptr)
    {
        Node* temp = current;
        current = current->next;

        delete temp;
    }

    head = nullptr;
    tail = nullptr;
}


// Add new song
string Playlist::add(const Song& s, const string& pos)
{
    if (s.id <= 0 || s.duration <= 0)
        return stateJson(false, "Invalid song ID or duration!");

    if (s.title.empty() || s.artist.empty())
        return stateJson(false, "Title and artist are required!");

    if (exists(s.id))
        return stateJson(false, "Duplicate song ID!");

    Node* newSong = new Node(s);

    if (head == nullptr)
    {
        head = newSong;
        tail = newSong;
    }
    else if (pos == "front")
    {
        newSong->next = head;
        head = newSong;
    }
    else
    {
        tail->next = newSong;
        tail = newSong;
    }

    count++;

    return stateJson(true, "Song added successfully!");
}


// Delete song
string Playlist::remove(int id)
{
    if (head == nullptr)
        return stateJson(false, "Playlist is empty!");

    Node* current = head;
    Node* previous = nullptr;

    while (current != nullptr && current->song.id != id)
    {
        previous = current;
        current = current->next;
    }

    if (current == nullptr)
        return  stateJson(false, "Song not found!");

    if (current == head)
        head = head->next;
    else
        previous->next = current->next;

    if (current == tail)
        tail = previous;

    delete current;

    count--;

    return stateJson(true, "Song deleted successfully!");
}


// Play next song
string Playlist::play()
{
    if (head == nullptr)
        return stateJson(false, "Playlist is empty!");

    Song playedSong = head->song;

    // Add song to history
    if (historySize == 5)
    {
        for (int i = 0; i < 4; i++)
        {
            history[i] = history[i + 1];
        }

        historySize--;
    }

    history[historySize] = playedSong;
    historySize++;

    // Move first song to the end
    if (head != tail)
    {
        Node* temp = head;

        head = head->next;
        temp->next = nullptr;

        tail->next = temp;
        tail = temp;
    }

    // Return the played song separately
    string result = stateJson(true, "Now playing: " + playedSong.title);

    result.pop_back();

    result += ",\"song\":" + songJson(playedSong) + "}";

    return result;
}


// Search for song
string Playlist::search(const string& query) const
{
    string searchText = query;

    // Remove spaces from beginning
    while (!searchText.empty() && searchText[0] == ' ')
        searchText.erase(0, 1);

    // Remove spaces from end
    while (!searchText.empty() && searchText.back() == ' ')
        searchText.pop_back();

    // Remove # before ID
    if (!searchText.empty() && searchText[0] == '#')
        searchText.erase(0, 1);

    Node* current = head;

    while (current != nullptr)
    {
        string idText = to_string(current->song.id);

        if (idText == searchText ||
            lower(current->song.title) == lower(searchText) ||
            lower(current->song.artist) == lower(searchText))
        {
            string result = stateJson(true, "Song found!");

            result.pop_back();

            result += ",\"song\":" + songJson(current->song) + "}";

            return result;
        }

        current = current->next;
    }

    return stateJson(false, "Song not found!");
}


// Update song duration
string Playlist::updateDuration(int id, int duration)
{
    if (duration <= 0)
        return stateJson(false, "Invalid duration!");

    Node* current = head;

    while (current != nullptr)
    {
        if (current->song.id == id)
        {
            current->song.duration = duration;

            return stateJson(true, "Duration updated successfully!");
        }

        current = current->next;
    }

    return stateJson(false, "Song not found!");
}


// Return playlist state
string Playlist::state() const
{
    return stateJson(true, "Playlist loaded successfully!");
}


// Split commands using tabs
vector<string> splitTabs(string line)
{
    vector<string> parts;

    string part = "";

    for (int i = 0; i < line.length(); i++)
    {
        if (line[i] == '\t')
        {
            parts.push_back(part);
            part = "";
        }
        else
        {
            part += line[i];
        }
    }

    parts.push_back(part);

    return parts;
}


// Main function
int main()
{
    Playlist playlist;

    string line;

    while (getline(cin, line))
    {
        vector<string> data = splitTabs(line);

        if (data.empty())
            continue;

        string command = data[0];
        string result;

        // Show playlist
        if (command == "STATE")
        {
            result = playlist.state();
        }

        // Add song
        else if (command == "ADD" && data.size() >= 7)
        {
            Song s;

            s.id = stoi(data[1]);
            s.duration = stoi(data[2]);

            string position = data[3];

            s.title = data[4];
            s.artist = data[5];
            s.file = data[6];

            result = playlist.add(s, position);
        }

        // Delete song
        else if (command == "DELETE" && data.size() >= 2)
        {
            result = playlist.remove(stoi(data[1]));
        }

        // Play song
        else if (command == "PLAY")
        {
            result = playlist.play();
        }

        // Search song
        else if (command == "SEARCH" && data.size() >= 2)
        {
            result = playlist.search(data[1]);
        }

        // Update duration
        else if (command == "DURATION" && data.size() >= 3)
        {
            result = playlist.updateDuration(
                stoi(data[1]),
                stoi(data[2])
            );
        }

        else
        {
            result = "{\"ok\":false,\"message\":\"Invalid command!\"}";
        }

        cout << result << endl;
    }

    return 0;
}
